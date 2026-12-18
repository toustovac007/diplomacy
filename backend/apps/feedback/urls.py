from django.urls import path

from . import views, github_views
from .actions import AdminAction
from .admin_views import Administration

urlpatterns = [
    path("github/webhook/", github_views.IssueWebhook.as_view()),
    path("admin/<int:pk>/github/", github_views.IssueAction.as_view()),
    *[path(f"admin/{section}/<int:pk>/", AdminAction.as_view(), {"section": section})
      for section in ("players", "games")],
    *[path(f"admin/{section}/", Administration.as_view(), {"section": section})
      for section in ("overview", "players", "games", "audit")],
    path("counts/", views.Counts.as_view()),
    path("admin/export/", views.Export.as_view()),
    path("admin/delete/", views.DeleteTickets.as_view()),
]
for prefix, staff in (("", False), ("admin/", True)):
    urlpatterns += [
        path(prefix, views.Inbox.as_view(staff=staff)),
        path(prefix + "<int:pk>/", views.Thread.as_view(staff=staff)),
        path(prefix + "<int:pk>/read/", views.MarkRead.as_view(staff=staff)),
        path(prefix + "<int:pk>/images/<int:image_id>/", views.ImageView.as_view(staff=staff)),
    ]
