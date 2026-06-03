import uuid
from django.db import models


class Style(models.Model):
    """AI 人格风格，内置 10 种 + 用户自定义。prompt 字段存 system prompt 全文。"""
    id         = models.CharField(max_length=50, primary_key=True)  # 如 'gentle', 'tsundere'
    name       = models.CharField(max_length=50)                    # 显示名称，如 '温柔'
    color      = models.CharField(max_length=20)                    # 标签色，如 '#FFB5C8'
    prompt     = models.TextField()                                 # system prompt 全文
    is_custom  = models.BooleanField(default=False)                 # 用户自建为 True
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return self.name


class Conversation(models.Model):
    """一个对话会话，绑定一个风格，包含多条消息。"""
    id         = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    title      = models.CharField(max_length=100, default="新对话")  # 自动取首条消息前 20 字
    style      = models.ForeignKey(Style, on_delete=models.PROTECT)  # 风格删除时保护对话
    is_pinned  = models.BooleanField(default=False)                  # 置顶
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)                 # 每次有新消息时更新

    class Meta:
        ordering = ["-is_pinned", "-updated_at"]  # 置顶的在前，然后按最近更新排

    def __str__(self):
        return self.title


class Message(models.Model):
    """对话中的单条消息，软删除（is_deleted=True 时不参与上下文构建）。"""
    ROLE_CHOICES = [("user", "用户"), ("assistant", "AI")]

    id           = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="messages")
    role         = models.CharField(max_length=20, choices=ROLE_CHOICES)
    content      = models.TextField()
    token_count  = models.IntegerField(default=0)   # 存入时计算，用于前端展示统计
    is_deleted   = models.BooleanField(default=False)
    created_at   = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return f"{self.role}: {self.content[:40]}"


class AppConfig(models.Model):
    """用户偏好配置，key-value 形式存 SQLite，如字体大小、主题色等。"""
    key   = models.CharField(max_length=100, primary_key=True)
    value = models.TextField()

    def __str__(self):
        return self.key
