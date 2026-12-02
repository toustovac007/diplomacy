from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import User


@admin.register(User)
class DiplomacyUserAdmin(UserAdmin):
    fieldsets = (*UserAdmin.fieldsets, ("Účet", {"fields": ("account_type",)}))
    add_fieldsets = (*UserAdmin.add_fieldsets, ("Účet", {"fields": ("account_type",)}))
    list_display = (*UserAdmin.list_display, "account_type")
    list_filter = (*UserAdmin.list_filter, "account_type")
