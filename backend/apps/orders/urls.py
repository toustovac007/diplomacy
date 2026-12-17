from django.urls import path

from .views import (
    PreviousResolvedOrdersView,
    OrderListCreateView,
    MovementOrderCancelView,
    RetreatOrderListCreateView,
    AdjustmentOrderListCreateView,
    AdjustmentStatusView,
    AdjustmentOrderCancelView,
)


urlpatterns = [
    path("games/<int:game_id>/<int:order_id>/", MovementOrderCancelView.as_view(), name="movement-order-cancel"),
    path("games/<int:game_id>/previous/", PreviousResolvedOrdersView.as_view(), name="previous-resolved-orders"),
    path("games/<int:game_id>/adjustment-status/", AdjustmentStatusView.as_view(), name="adjustment-status"),
    path("games/<int:game_id>/adjustments/<int:order_id>/", AdjustmentOrderCancelView.as_view(), name="adjustment-order-cancel"),
    path(
        "games/<int:game_id>/",
        OrderListCreateView.as_view(),
        name="order-list-create",
    ),

    path(
        "games/<int:game_id>/retreats/",
        RetreatOrderListCreateView.as_view(),
        name="retreat-order-list-create",
    ),

    path(
        "games/<int:game_id>/adjustments/",
        AdjustmentOrderListCreateView.as_view(),
        name="adjustment-order-list-create",
    ),

]
