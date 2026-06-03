from django.contrib import admin
from django.urls import path
from django.views.generic import RedirectView
from chat.api import api
from chat.views import index

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", api.urls),
    path("", index, name="index"),
]
