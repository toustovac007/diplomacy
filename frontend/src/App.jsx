import { lazy, Suspense, useEffect, useState } from "react";
import api from "./services/api";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";

import { invitationCode } from "./services/invitation";
import Login from "./pages/login";
import Register from "./pages/register";
import Home from "./pages/home";
import GameDetail from "./pages/gameDetail";
import OAuthCallback from "./pages/OAuthCallback";
import VerifyEmail from "./pages/VerifyEmail";
import Ranking from "./pages/Ranking";
import Landing from "./pages/Landing";

import { useAuth } from "./context/AuthContext";
import { useTranslation } from "./i18n";

const FeedbackPage = lazy(() => import("./feedback/FeedbackPage"));
const GuidePage = lazy(() => import("./pages/GuidePage"));

function SignIn() {
    const [showRegister, setShowRegister] = useState(false);
    return showRegister
        ? <Register onBackToLogin={() => setShowRegister(false)} />
        : <Login onRegisterClick={() => setShowRegister(true)} />;
}

function MainRoutes() {
    const { hash } = useLocation();
    const { user, loading, restoreFailed, retryRestore } = useAuth();
    const { t } = useTranslation("common");
    const username = user?.username;
    useEffect(() => {
        if (!username) return;
        const controller = new AbortController();
        const report = () => {
            if (document.visibilityState === "visible") {
                api.post("users/presence/", null, { signal: controller.signal, timeout: 10000 })
                    .catch(() => { /* Retry on the next visible interval. */ });
            }
        };
        report();
        const timer = window.setInterval(report, 120000);
        document.addEventListener("visibilitychange", report);
        return () => {
            controller.abort();
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", report);
        };
    }, [username]);

    if (loading) {
        return <p>{t("loading")}</p>;
    }
    if (restoreFailed) {
        return <main>
            <p role="alert">{t("restoreFailed")}</p>
            <button type="button" onClick={retryRestore}>{t("retry")}</button>
        </main>;
    }


    return (
        <Routes>
            <Route path="/login" element={user ? <Navigate to="/" replace /> : <SignIn />} />
            <Route path="/feedback/*" element={user
                ? <Suspense fallback={<p>{t("loading")}</p>}><FeedbackPage key={user.username} /></Suspense>
                : <SignIn />} />
            <Route path="/ranking" element={<Ranking />} />
            <Route path="/controls" element={<Suspense fallback={<p>{t("loading")}</p>}><GuidePage kind="controls" /></Suspense>} />
            <Route path="/rules" element={<Suspense fallback={<p>{t("loading")}</p>}><GuidePage kind="rules" /></Suspense>} />
            <Route
                path="/"
                element={user ? <Home /> : invitationCode(hash) ? <SignIn /> : <Landing />}
            />

            <Route
                path="/games/:gameId"
                element={user ? <GameDetail /> : <SignIn />}
            />

            <Route
                path="*"
                element={
                    <Navigate
                        to="/"
                        replace
                    />
                }
            />
        </Routes>
    );
}


export default function App() {
    return <Routes>
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/oauth/callback" element={<OAuthCallback />} />
        <Route path="*" element={<MainRoutes />} />
    </Routes>;
}
