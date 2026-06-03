# 上下文窗口管理：把历史消息裁剪到 256k token 以内，确保 system prompt 永不丢失。
# Ollama 超出 num_ctx 时会静默截断（且优先丢最老的，包括 system prompt），所以必须自己管。

from .ai_config import count_tokens, CONTEXT_MAX_HISTORY, CONTEXT_RESERVE, CHAT_PARAMS
from .models import Conversation, Message


def build_messages(conversation_id, new_user_message: str) -> list[dict]:
    """
    组装发给 Ollama 的 messages 列表：
      [system prompt] + [历史消息（从新到旧裁剪）] + [当前用户消息]
    """
    conv = Conversation.objects.select_related("style").get(id=conversation_id)
    system_prompt = conv.style.prompt  # 从 DB 读，不再 import system_prompts

    # 先算 system prompt + 新消息 + 预留空间 占掉的 token 数
    used_tokens = (
        count_tokens(system_prompt)
        + count_tokens(new_user_message)
        + CONTEXT_RESERVE
    )

    messages = []
    # 从最新的历史消息往旧走，直到快满就停
    history = (
        Message.objects.filter(conversation_id=conversation_id, is_deleted=False)
        .order_by("-created_at")
    )

    for msg in history:
        t = count_tokens(msg.content)
        if used_tokens + t > CONTEXT_MAX_HISTORY:
            break  # 再加就超了，丢掉更旧的
        messages.insert(0, {"role": msg.role, "content": msg.content})
        used_tokens += t

    return (
        [{"role": "system", "content": system_prompt}]
        + messages
        + [{"role": "user", "content": new_user_message}]
    )
