from rest_framework.permissions import IsAuthenticated


class RegisteredOnly(IsAuthenticated):
    def has_permission(self, request, view):
        return super().has_permission(request, view) and not request.user.is_guest
