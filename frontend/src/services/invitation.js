// The fragment stays out of HTTP request URLs and referrer headers.
export function invitationCode(hash) {
    return /^#invite=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.exec(hash)?.[1] ?? "";
}
