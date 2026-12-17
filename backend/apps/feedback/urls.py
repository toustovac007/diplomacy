from django.urls import path

from . import views

urlpatterns = [
    path("counts/", views.Counts.as_view()),
    path("admin/export/", views.Export.as_view()),
]
for prefix, staff in (("", False), ("admin/", True)):
    urlpatterns += [
        path(prefix, views.Inbox.as_view(staff=staff)),
        path(prefix + "<int:pk>/", views.Thread.as_view(staff=staff)),
        path(prefix + "<int:pk>/read/", views.MarkRead.as_view(staff=staff)),
        path(prefix + "<int:pk>/images/<int:image_id>/", views.ImageView.as_view(staff=staff)),
    ]
