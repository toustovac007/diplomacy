from django.contrib import admin
from django.utils.html import format_html

from .models import Ticket


@admin.register(Ticket)
class TicketAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "kind", "category", "state", "priority", "updated", "manage")
    list_filter = ("kind", "state", "priority")
    search_fields = ("title", "author__username", "description")
    readonly_fields = ("manage",)

    def has_module_permission(self, request):
        return request.user.is_staff and not request.user.is_guest

    def has_view_permission(self, request, obj=None):
        return self.has_module_permission(request)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.display(description="Diplomacie")
    def manage(self, obj):
        return format_html('<a href="/feedback/admin/{}">#{}</a>', obj.pk, obj.pk)
