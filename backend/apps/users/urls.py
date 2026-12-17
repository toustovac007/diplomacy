from django.urls import path

from .guest import GuestView
from .views import RegisterView, MeView, LogoutView, TokensView, RankingView, PresenceView, PublicStatsView
from .oauth_views import ProvidersView, IdentitiesView, StartView, LinkStartView, CallbackView, ExchangeView
from .verification_views import ResendVerificationView, ConfirmVerificationView
from .payment_views import PremiumCheckoutView, StripeWebhookView


urlpatterns = [
    path("guest/", GuestView.as_view(), name="guest"),
    path("presence/", PresenceView.as_view()),
    path("public-stats/", PublicStatsView.as_view()),
    path("premium/checkout/", PremiumCheckoutView.as_view(), name="premium-checkout"),
    path("premium/webhook/", StripeWebhookView.as_view(), name="stripe-webhook"),
    path("tokens/", TokensView.as_view()),
    path("ranking/", RankingView.as_view()),
    path("email/verification/request/", ResendVerificationView.as_view()),
    path("email/verification/confirm/", ConfirmVerificationView.as_view()),
    path("oauth/providers/", ProvidersView.as_view()),
    path("oauth/identities/", IdentitiesView.as_view()),
    path("oauth/exchange/", ExchangeView.as_view()),
    path("oauth/<str:provider>/start/", StartView.as_view()),
    path("oauth/<str:provider>/link/start/", LinkStartView.as_view()),
    path("oauth/<str:provider>/callback/", CallbackView.as_view()),
    path("logout/", LogoutView.as_view(), name="logout"),
    path("register/", RegisterView.as_view(), name="register"),
    path("me/", MeView.as_view(), name="me"),
]
