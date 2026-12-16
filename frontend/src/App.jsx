import { lazy, Suspense, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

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

const GuidePage = lazy(() => import("./pages/GuidePage"));

function SignIn() {
    const [showRegister, setShowRegister] = useState(false);
    return showRegister
        ? <Register onBackToLogin={() => setShowRegister(false)} />
        : <Login onRegisterClick={() => setShowRegister(true)} />;
}

function MainRoutes() {
    const { user, loading } = useAuth();
    const { t } = useTranslation("common");

    if (loading) {
        return <p>{t("loading")}</p>;
    }


    return (
        <Routes>
            <Route path="/login" element={user ? <Navigate to="/" replace /> : <SignIn />} />
            <Route path="/ranking" element={user ? <Ranking /> : <SignIn />} />
            <Route path="/controls" element={<Suspense fallback={<p>{t("loading")}</p>}><GuidePage kind="controls" /></Suspense>} />
            <Route path="/rules" element={<Suspense fallback={<p>{t("loading")}</p>}><GuidePage kind="rules" /></Suspense>} />
            <Route
                path="/"
                element={user ? <Home /> : <Landing />}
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
