# AI 参数配置，与 Django settings.py 分离。
# 所有模型配置都用 OpenAI v1 兼容格式，方便随时换成 OpenAI / 其他服务商。

# ── 聊天模型（对话回复用）─────────────────────────────────
# 换成 OpenAI：base_url="https://api.openai.com/v1", model="gpt-4o", api_key="sk-..."
CHAT_MODEL = {
    "base_url": "http://localhost:11434/v1",
    "model":    "gpt-oss:120b",
    "api_key":  "ollama",           # Ollama 本地不校验，保留字段方便切换
}

# ── 标题总结模型（对话标题自动生成用）───────────────────────
# 可以设置成更轻量的模型，比如 qwen3:4b，节省资源
TITLE_MODEL = {
    "base_url": "http://localhost:11434/v1",
    "model":    "gpt-oss:120b",
    "api_key":  "ollama",
}

# ── 聊天生成参数 ────────────────────────────────────────────
# Ollama 用 options 字段透传；OpenAI 直接放顶层（llm_client 会处理）
CONTEXT_WINDOW      = 256_000
CONTEXT_RESERVE     = 4_000               # 预留给 system prompt + 当前新消息
CONTEXT_MAX_HISTORY = CONTEXT_WINDOW - CONTEXT_RESERVE

CHAT_PARAMS = {
    "temperature":    0.8,
    "top_p":          0.9,
    "repeat_penalty": 1.1,
    "num_ctx":        CONTEXT_WINDOW,
}

# ── 标题生成参数（保守、简短）─────────────────────────────
TITLE_PARAMS = {
    "temperature": 0.3,
    "num_ctx":     2048,
}

# ── Token 计数 ─────────────────────────────────────────────
# gpt-oss 使用 GPT-2 BPE，词表 201k（无法直接 load tiktoken gpt2 的 50k 词表）
# 用 cl100k_base（GPT-4 tokenizer，100k 词表，同为 BPE，中文每字约 1 token）近似
# 误差 10-20%，配合 CONTEXT_RESERVE 足够安全
import tiktoken as _tiktoken

_TOKENIZER = _tiktoken.get_encoding("cl100k_base")


def count_tokens(text: str) -> int:
    """返回文本的估算 token 数（用 cl100k_base 近似 gpt-oss 词表）"""
    return len(_TOKENIZER.encode(text))
