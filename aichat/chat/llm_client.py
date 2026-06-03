# 通用 OpenAI v1 兼容客户端，支持 Ollama / OpenAI / 任意兼容服务。
# 所有函数接收 model_config dict（含 base_url / model / api_key）。

import json
import httpx
from .ai_config import CHAT_MODEL, CHAT_PARAMS


def _headers(model_config: dict) -> dict:
    """构造请求头，兼容需要 Bearer token 的服务（OpenAI 等）"""
    return {
        "Authorization": f"Bearer {model_config.get('api_key', 'ollama')}",
        "Content-Type":  "application/json",
    }


def _chat_payload(model_config: dict, messages: list[dict], params: dict, stream: bool) -> dict:
    """
    组装 /v1/chat/completions 请求体。
    Ollama 用 options 字段传生成参数；OpenAI 用顶层字段（temperature / top_p 等）。
    两者共用同一套参数，Ollama 会忽略不认识的顶层字段，OpenAI 忽略 options。
    """
    ollama_only = {"num_ctx", "repeat_penalty"}     # 仅 Ollama 支持，放 options
    top_level   = {k: v for k, v in params.items() if k not in ollama_only}
    options     = {k: v for k, v in params.items() if k in ollama_only}

    payload = {
        "model":    model_config["model"],
        "messages": messages,
        "stream":   stream,
        **top_level,
    }
    if options:
        payload["options"] = options
    return payload


def stream_chat(messages: list[dict], model_config: dict = None, params: dict = None):
    """
    流式调用，逐 token yield 字符串。
    默认使用 ai_config.CHAT_MODEL 和 CHAT_PARAMS，也可传入其他配置。
    """
    cfg    = model_config or CHAT_MODEL
    prms   = params or CHAT_PARAMS
    url    = f"{cfg['base_url'].rstrip('/')}/chat/completions"
    payload = _chat_payload(cfg, messages, prms, stream=True)

    with httpx.Client(timeout=None) as client:
        with client.stream("POST", url, json=payload, headers=_headers(cfg)) as resp:
            resp.raise_for_status()
            for line in resp.iter_lines():
                if not line or line == "data: [DONE]":
                    continue
                if line.startswith("data: "):
                    line = line[6:]
                try:
                    chunk = json.loads(line)
                    delta = chunk["choices"][0]["delta"].get("content", "")
                    if delta:
                        yield delta
                except (json.JSONDecodeError, KeyError):
                    continue


def call_once(messages: list[dict], model_config: dict, params: dict) -> str:
    """
    非流式调用，返回完整回复字符串。
    用于标题生成等不需要流式的场景。
    """
    url     = f"{model_config['base_url'].rstrip('/')}/chat/completions"
    payload = _chat_payload(model_config, messages, params, stream=False)

    with httpx.Client(timeout=30) as client:
        resp = client.post(url, json=payload, headers=_headers(model_config))
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"].strip()


def check_connection(model_config: dict = None) -> bool:
    """检查服务是否在线。Ollama 检查 /api/tags；其他服务检查 base_url 本身。"""
    cfg = model_config or CHAT_MODEL
    base = cfg["base_url"].rstrip("/")

    # Ollama 有专用 tags 端点；通用服务就 GET base_url 试一下
    candidates = []
    if "11434" in base or "ollama" in base.lower():
        candidates.append(base.replace("/v1", "") + "/api/tags")
    candidates.append(base + "/models")

    for url in candidates:
        try:
            r = httpx.get(url, timeout=3, headers=_headers(cfg))
            if r.status_code < 500:
                return True
        except Exception:
            continue
    return False
