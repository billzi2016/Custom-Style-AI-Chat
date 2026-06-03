from django.contrib import admin
from .models import Style, Conversation, Message, AppConfig

@admin.register(Style)
class StyleAdmin(admin.ModelAdmin):
    list_display = ["id", "name", "color", "is_custom", "created_at"]

@admin.register(Conversation)
class ConversationAdmin(admin.ModelAdmin):
    list_display = ["title", "style", "is_pinned", "updated_at"]

@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ["conversation", "role", "token_count", "is_deleted", "created_at"]

@admin.register(AppConfig)
class AppConfigAdmin(admin.ModelAdmin):
    list_display = ["key", "value"]
