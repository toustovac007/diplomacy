import { lazy, Suspense, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import Login from "./pages/login";
import Register from "./pages/register";
import Home from "./pages/home";
import GameDetail from "./pages/gameDetail";
import OAuthCallback from "./pages/OAuthCallback";
import VerifyEmail from "./pages/VerifyEmail";
import Ranking from "./pages/Ranking";

import { useAuth } from "./context/AuthContext";
import { useTranslation } from "./i18n";

const GuidePage = lazy(() => import("./pages/GuidePage"));

function AuthenticatedApp() {
    const { user, loading } = useAuth();
    const { t } = useTranslation("common");

    const [showRegister, setShowRegister] = useState(false);


    if (loading) {
        return <p>{t("loading")}</p>;
    }


    if (!user) {
        if (showRegister) {
            return (
                <Register
                    onBackToLogin={() =>
                        setShowRegister(false)
                    }
                />
            );
        }

        return (
            <Login
                onRegisterClick={() =>
                    setShowRegister(true)
                }
            />
        );
    }


    return (
        <Routes>
            <Route path="/ranking" element={<Ranking />} />
            <Route path="/controls" element={<Suspense fallback={<p>{t("loading")}</p>}><GuidePage kind="controls" /></Suspense>} />
            <Route path="/rules" element={<Suspense fallback={<p>{t("loading")}</p>}><GuidePage kind="rules" /></Suspense>} />
            <Route
                path="/"
                element={<Home />}
            />

            <Route
                path="/games/:gameId"
                element={<GameDetail />}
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
        <Route path="*" element={<AuthenticatedApp />} />
    </Routes>;
}
