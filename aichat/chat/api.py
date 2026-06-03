# Django Ninja API，所有前端接口都在这里定义。
# 路由挂在 /api/ 下，见 core/urls.py。

import json
from django.http import StreamingHttpResponse
from ninja import NinjaAPI, Schema
from ninja.errors import HttpError
from .models import Style, Conversation, Message, AppConfig
from .context_manager import build_messages
from .llm_client import stream_chat, call_once, check_connection
from .ai_config import count_tokens, CHAT_MODEL, CHAT_PARAMS, TITLE_MODEL, TITLE_PARAMS

api = NinjaAPI(urls_namespace="chat")


# ── 请求/响应 Schema ────────────────────────────────────────

class ConversationCreate(Schema):
    style_id: str
    title: str = "新对话"

class ConversationPatch(Schema):
    title: str | None = None
    is_pinned: bool | None = None

class StyleCreate(Schema):
    name: str
    color: str
    prompt: str

class ChatMessage(Schema):
    content: str          # 用户输入的消息内容

class ConfigPatch(Schema):
    key: str
    value: str


# ── 风格接口 ────────────────────────────────────────────────

@api.get("/styles")
def list_styles(request):
    """列出所有风格（内置 + 自定义）"""
    return [
        {"id": s.id, "name": s.name, "color": s.color, "is_custom": s.is_custom}
        for s in Style.objects.all()
    ]

@api.post("/styles", response={201: dict})
def create_style(request, payload: StyleCreate):
    """创建自定义风格，id 自动生成"""
    import uuid
    style = Style.objects.create(
        id=f"custom_{uuid.uuid4().hex[:8]}",
        name=payload.name,
        color=payload.color,
        prompt=payload.prompt,
        is_custom=True,
    )
    return 201, {"id": style.id, "name": style.name}

@api.delete("/styles/{style_id}", response={204: None})
def delete_style(request, style_id: str):
    """只能删自定义风格，内置风格不可删"""
    style = Style.objects.filter(id=style_id, is_custom=True).first()
    if not style:
        raise HttpError(404, "找不到该风格或不可删除内置风格")
    style.delete()
    return 204, None


# ── 对话接口 ────────────────────────────────────────────────

@api.get("/conversations")
def list_conversations(request, q: str = ""):
    """列出所有对话，可按标题搜索（?q=关键词）"""
    qs = Conversation.objects.select_related("style").all()
    if q:
        qs = qs.filter(title__icontains=q)
    return [
        {
            "id": str(c.id),
            "title": c.title,
            "style": {"id": c.style.id, "name": c.style.name, "color": c.style.color},
            "is_pinned": c.is_pinned,
            "updated_at": c.updated_at.isoformat(),
        }
        for c in qs
    ]

@api.post("/conversations", response={201: dict})
def create_conversation(request, payload: ConversationCreate):
    """新建对话，必须指定风格 style_id"""
    style = Style.objects.filter(id=payload.style_id).first()
    if not style:
        raise HttpError(404, "风格不存在")
    conv = Conversation.objects.create(style=style, title=payload.title)
    return 201, {"id": str(conv.id), "title": conv.title}

@api.get("/conversations/{conv_id}")
def get_conversation(request, conv_id: str):
    """获取对话详情及所有未删除消息"""
    conv = Conversation.objects.select_related("style").filter(id=conv_id).first()
    if not conv:
        raise HttpError(404, "对话不存在")
    messages = conv.messages.filter(is_deleted=False).values(
        "id", "role", "content", "token_count", "created_at"
    )
    return {
        "id": str(conv.id),
        "title": conv.title,
        "style": {"id": conv.style.id, "name": conv.style.name, "color": conv.style.color},
        "is_pinned": conv.is_pinned,
        "messages": [
            {**m, "id": str(m["id"]), "created_at": m["created_at"].isoformat()}
            for m in messages
        ],
    }

@api.patch("/conversations/{conv_id}")
def patch_conversation(request, conv_id: str, payload: ConversationPatch):
    """修改对话标题或置顶状态"""
    conv = Conversation.objects.filter(id=conv_id).first()
    if not conv:
        raise HttpError(404, "对话不存在")
    if payload.title is not None:
        conv.title = payload.title
    if payload.is_pinned is not None:
        conv.is_pinned = payload.is_pinned
    conv.save()
    return {"id": str(conv.id), "title": conv.title, "is_pinned": conv.is_pinned}

@api.delete("/conversations/{conv_id}", response={204: None})
def delete_conversation(request, conv_id: str):
    """删除对话及其所有消息（级联删除）"""
    Conversation.objects.filter(id=conv_id).delete()
    return 204, None


# ── 聊天接口（SSE 流式）────────────────────────────────────

@api.post("/conversations/{conv_id}/chat")
def chat(request, conv_id: str, payload: ChatMessage):
    """
    发送消息并以 SSE 流式返回 AI 回复。
    前端用 fetch + ReadableStream 接收，每个事件是 {"token": "..."}，
    结束时发 {"done": true}，出错发 {"error": "..."}。
    """
    conv = Conversation.objects.select_related("style").filter(id=conv_id).first()
    if not conv:
        raise HttpError(404, "对话不存在")

    # 先把用户消息存库
    Message.objects.create(
        conversation=conv,
        role="user",
        content=payload.content,
        token_count=count_tokens(payload.content),
    )

    # 组装带上下文的 messages 列表
    messages = build_messages(conv_id, payload.content)

    def event_stream():
        full_content = []
        try:
            for token in stream_chat(messages, CHAT_MODEL, CHAT_PARAMS):
                full_content.append(token)
                data = json.dumps({"token": token}, ensure_ascii=False)
                yield f"data: {data}\n\n"

            # 流结束，把完整 AI 回复存库
            content = "".join(full_content)
            Message.objects.create(
                conversation=conv,
                role="assistant",
                content=content,
                token_count=count_tokens(content),
            )
            conv.save()  # 刷新 updated_at，让侧边栏排序正确
            yield f"data: {json.dumps({'done': True})}\n\n"

        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"

    response = StreamingHttpResponse(event_stream(), content_type="text/event-stream")
    response["Cache-Control"] = "no-cache"
    response["X-Accel-Buffering"] = "no"  # 关闭 nginx 缓冲（如果有 nginx 代理）
    return response


# ── 消息操作 ────────────────────────────────────────────────

@api.delete("/messages/{msg_id}", response={204: None})
def delete_message(request, msg_id: str):
    """软删除单条消息（is_deleted=True，不会参与上下文构建）"""
    Message.objects.filter(id=msg_id).update(is_deleted=True)
    return 204, None

@api.post("/messages/{msg_id}/regenerate")
def regenerate_message(request, msg_id: str):
    """
    重新生成某条 AI 回复：
    1. 把原回复软删除
    2. 找到对应的用户消息
    3. 重新流式生成
    """
    msg = Message.objects.select_related("conversation__style").filter(
        id=msg_id, role="assistant"
    ).first()
    if not msg:
        raise HttpError(404, "消息不存在")

    msg.is_deleted = True
    msg.save()

    # 找这条 AI 消息之前最近的一条用户消息
    prev_user = (
        Message.objects.filter(
            conversation=msg.conversation,
            role="user",
            created_at__lt=msg.created_at,
            is_deleted=False,
        )
        .order_by("-created_at")
        .first()
    )
    if not prev_user:
        raise HttpError(400, "找不到对应的用户消息")

    messages = build_messages(str(msg.conversation_id), prev_user.content)

    def event_stream():
        full_content = []
        try:
            for token in stream_chat(messages, CHAT_MODEL, CHAT_PARAMS):
                full_content.append(token)
                yield f"data: {json.dumps({'token': token}, ensure_ascii=False)}\n\n"

            content = "".join(full_content)
            Message.objects.create(
                conversation=msg.conversation,
                role="assistant",
                content=content,
                token_count=count_tokens(content),
            )
            yield f"data: {json.dumps({'done': True})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"

    response = StreamingHttpResponse(event_stream(), content_type="text/event-stream")
    response["Cache-Control"] = "no-cache"
    response["X-Accel-Buffering"] = "no"
    return response


# ── 用户配置 ────────────────────────────────────────────────

@api.get("/config")
def get_config(request):
    """读取所有用户配置（字体大小、主题等）"""
    return {c.key: c.value for c in AppConfig.objects.all()}

@api.patch("/config")
def set_config(request, payload: ConfigPatch):
    """写入或更新一条配置"""
    obj, _ = AppConfig.objects.update_or_create(
        key=payload.key, defaults={"value": payload.value}
    )
    return {"key": obj.key, "value": obj.value}


# ── 自动生成对话标题 ─────────────────────────────────────────

@api.post("/conversations/{conv_id}/generate-title")
def generate_title(request, conv_id: str):
    """
    用 TITLE_MODEL 根据对话第一条用户消息生成标题（10 字以内）。
    前端在第一次 AI 回复完成后调用一次即可，之后标题不再自动变。
    """
    conv = Conversation.objects.filter(id=conv_id).first()
    if not conv:
        raise HttpError(404, "对话不存在")

    first_user_msg = (
        Message.objects.filter(conversation_id=conv_id, role="user", is_deleted=False)
        .order_by("created_at")
        .first()
    )
    if not first_user_msg:
        raise HttpError(400, "还没有用户消息")

    prompt = [
        {
            "role": "system",
            "content": (
                "你是一个对话标题生成器。"
                "根据用户输入，用10个字以内概括对话主题，"
                "只输出标题本身，不加引号、书名号或任何标点。"
            ),
        },
        {"role": "user", "content": first_user_msg.content[:500]},
    ]

    try:
        title = call_once(prompt, TITLE_MODEL, TITLE_PARAMS)
        title = title.strip("「」『』《》【】\"'").strip()[:30]
    except Exception:
        # 模型调用失败，降级为截断用户消息
        title = first_user_msg.content[:20].strip()

    conv.title = title or "新对话"
    conv.save(update_fields=["title"])
    return {"title": conv.title}


# ── 健康检查 ────────────────────────────────────────────────

@api.get("/health")
def health(request):
    """检查聊天模型和标题模型是否在线"""
    return {
        "chat_model":  check_connection(CHAT_MODEL),
        "title_model": check_connection(TITLE_MODEL),
    }
