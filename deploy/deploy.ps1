[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Kubeconfig,
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$')]
    [string]$ImageTag
)

$ErrorActionPreference = 'Stop'
$Kubeconfig = (Resolve-Path -LiteralPath $Kubeconfig).Path
$ManifestDirectory = Join-Path $PSScriptRoot 'k8s'
$ImageRepository = 'toustovac007/diplomacy'

function Invoke-Kube {
    & kubectl --kubeconfig $Kubeconfig --context student-cluster --namespace diplomacy @args
    if ($LASTEXITCODE -ne 0) { throw 'Kubernetes command failed. Inspect the output above.' }
}

function Apply-Manifest([string]$Name) {
    $manifest = Get-Content -Raw -Encoding utf8 -LiteralPath (Join-Path $ManifestDirectory $Name)
    $manifest = $manifest.Replace("ghcr.io/$ImageRepository-backend:master", "ghcr.io/$ImageRepository-backend:$ImageTag")
    $manifest = $manifest.Replace("ghcr.io/$ImageRepository-frontend:master", "ghcr.io/$ImageRepository-frontend:$ImageTag")
    $manifest | & kubectl --kubeconfig $Kubeconfig --context student-cluster --namespace diplomacy apply -f -
    if ($LASTEXITCODE -ne 0) { throw "Applying $Name failed." }
}

function Assert-ImagePublished([string]$Component) {
    $repository = "$ImageRepository-$Component"
    $reference = "ghcr.io/${repository}:$ImageTag"
    $scope = [Uri]::EscapeDataString("repository:${repository}:pull")
    $manifestTypes = @(
        'application/vnd.oci.image.index.v1+json'
        'application/vnd.oci.image.manifest.v1+json'
        'application/vnd.docker.distribution.manifest.list.v2+json'
        'application/vnd.docker.distribution.manifest.v2+json'
    )
    try {
        $auth = Invoke-RestMethod -Uri "https://ghcr.io/token?service=ghcr.io&scope=$scope" -TimeoutSec 15
        $headers = @{ Authorization = "Bearer $($auth.token)"; Accept = $manifestTypes -join ', ' }
        Invoke-WebRequest -Method Head -Uri "https://ghcr.io/v2/$repository/manifests/$ImageTag" `
            -Headers $headers -UseBasicParsing -TimeoutSec 15 | Out-Null
    } catch {
        if ($_.Exception.Response.StatusCode -eq [System.Net.HttpStatusCode]::NotFound) {
            throw "Image $reference has not been published. Wait for both GitHub Actions image jobs or use an already published tag."
        }
        throw "Could not verify image $reference in GHCR. $($_.Exception.Message)"
    }
}

# Verify both public images before changing any Kubernetes resources.
Assert-ImagePublished 'backend'
Assert-ImagePublished 'frontend'

# Preserve credentials and database contents across repeat deployments.
$existingSecret = Invoke-Kube get secret diplomacy-secrets --ignore-not-found -o name
if (-not $existingSecret) {
    $secret = @{
        apiVersion = 'v1'
        kind = 'Secret'
        metadata = @{ name = 'diplomacy-secrets'; namespace = 'diplomacy' }
        type = 'Opaque'
        stringData = @{
            POSTGRES_PASSWORD = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
            DJANGO_SECRET_KEY = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(64))
        }
    }
    $secret | ConvertTo-Json -Depth 5 | & kubectl --kubeconfig $Kubeconfig --context student-cluster --namespace diplomacy create -f -
    if ($LASTEXITCODE -ne 0) { throw 'Creating application credentials failed.' }
    Remove-Variable secret
}

Apply-Manifest 'config.yaml'
Apply-Manifest 'postgres.yaml'
Invoke-Kube rollout status statefulset/diplomacy-postgres --timeout=300s

# Updates pause the scheduler and web application before schema migrations.
# YAML patches avoid embedded quotes stripped by Windows PowerShell native arguments.
$existingCrons = @()
foreach ($cronName in @('diplomacy-deadlines', 'diplomacy-token-refills')) {
    $existingCron = Invoke-Kube get cronjob $cronName --ignore-not-found -o name
    if ($existingCron) {
        $existingCrons += $cronName
        Invoke-Kube patch cronjob $cronName --type merge -p 'spec: {suspend: true}'
    }
}
if ($existingCrons.Count -gt 0) {
    $jobs = Invoke-Kube get jobs -o json | ConvertFrom-Json
    foreach ($job in $jobs.items) {
        if ($job.status.active -gt 0 -and @($job.metadata.ownerReferences | Where-Object { $_.name -in $existingCrons }).Count -gt 0) {
            Invoke-Kube wait --for=condition=complete "job/$($job.metadata.name)" --timeout=330s
        }
    }
}
$existingApp = Invoke-Kube get deployment diplomacy --ignore-not-found -o name
if ($existingApp) {
    Invoke-Kube scale deployment diplomacy --replicas=0
    Invoke-Kube wait --for=delete pods -l app=diplomacy --timeout=120s
}

Invoke-Kube delete job diplomacy-migrate --ignore-not-found --wait=true
Apply-Manifest 'migrate.yaml'
Invoke-Kube wait --for=condition=complete job/diplomacy-migrate --timeout=330s
Apply-Manifest 'app.yaml'
# Scaling back up after migrations creates a fresh Pod with the current ConfigMap.
try {
    Invoke-Kube rollout status deployment/diplomacy --timeout=300s
} catch {
    try {
        Invoke-Kube get pods -l app=diplomacy -o wide
        $appPods = Invoke-Kube get pods -l app=diplomacy -o name
        foreach ($appPod in $appPods) {
            $podName = $appPod -replace '^pod/', ''
            Invoke-Kube get events --field-selector "involvedObject.kind=Pod,involvedObject.name=$podName"
        }
    } catch {
        Write-Warning "Could not read rollout diagnostics: $_"
    }
    throw
}
Apply-Manifest 'deadlines.yaml'
Apply-Manifest 'token-refills.yaml'
foreach ($cronName in $existingCrons) {
    Invoke-Kube patch cronjob $cronName --type merge -p 'spec: {suspend: false}'
}
Apply-Manifest 'ingress.yaml'
Invoke-Kube get 'pods,services,ingresses,pvc,cronjobs'
Write-Host 'Application deployed. Verify HTTPS and the certificate at https://diplomacy.kube.sspu-opava.cz.'

