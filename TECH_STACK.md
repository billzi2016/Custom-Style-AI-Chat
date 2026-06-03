# Tech Stack

## Backend

### Django 6
核心 Web 框架。ORM、模板引擎、Admin、静态文件、迁移系统全部开箱即用，不需要自己造轮子。项目设置放在 `core/settings.py`，业务逻辑全在 `chat/` 应用里。

### Django Ninja 1.6
基于 Django 的现代 API 框架，用 Python 类型注解自动生成接口文档。比 DRF 轻量，支持异步，与 Django ORM 完全兼容。所有接口定义在 `chat/api.py`，统一挂载在 `/api/` 路由下。

### SQLite
Django 默认数据库，本地部署零配置。存储对话历史、消息记录、风格配置和用户偏好，单文件 `db.sqlite3` 搞定一切。

### httpx
Python 异步 HTTP 客户端，用于与 Ollama 通信。支持流式响应（`client.stream()`），配合 Django 的 `StreamingHttpResponse` 实现逐 token 推送。

### tiktoken
OpenAI 开源的 BPE tokenizer 库。用 `cl100k_base` 编码近似计算 gpt-oss 的 token 数（gpt-oss 词表 201k，cl100k 词表 100k，同为 BPE 算法，中文每字约 1 token，误差 10-20%）。用于上下文裁剪，确保不超出 256k 窗口。

---

## AI

### Ollama
本地大模型运行时，提供 OpenAI 兼容的 `/v1/chat/completions` 接口。所有模型数据留在本机，无需联网，无隐私风险。

### gpt-oss:120b
主力模型，116.8B 参数，MXFP4 量化，65GB。架构为 `gptoss`（MoE，128 专家激活 4 个），原生上下文 131k，通过 `num_ctx` 参数扩展到 256k。同时用作聊天模型（`CHAT_MODEL`）和标题总结模型（`TITLE_MODEL`），两者独立配置，可分别替换。

### OpenAI v1 API 兼容格式
所有模型调用统一走 `/v1/chat/completions`，配置结构为 `{"base_url", "model", "api_key"}`。想换 OpenAI、DeepSeek 或其他兼容服务，只改 `ai_config.py` 里对应的 dict 即可，业务代码不用动。

---

## Frontend

### Django Templates
服务端渲染 HTML，首屏直接输出完整页面，无需等待 JS 加载。风格列表在服务端注入模板，避免额外 API 请求。

### Vanilla JS (ES2022)
无框架，无构建工具，无 `node_modules`。用原生 `fetch` + `ReadableStream` 接收 SSE 流式输出，用 `AbortController` 实现停止生成。

### marked.js 12（CDN）
Markdown 解析库，流式阶段显示纯文本 + 光标，回复完成后一次性渲染为 Markdown，避免每个 token 都解析带来的抖动。

### highlight.js 11（CDN）
代码语法高亮，自动识别语言，支持深色 / 浅色两套主题跟随整体主题切换。代码块带语言标签和一键复制按钮。

---

## 架构决策

| 决策 | 选择 | 放弃 | 原因 |
|------|------|------|------|
| API 层 | Django Ninja | DRF / 裸视图 | 类型安全，代码量少 |
| 流式推送 | SSE（StreamingHttpResponse） | WebSocket | 单向推送够用，不需要双向通道 |
| 前端框架 | 无（Vanilla JS） | React / Vue | 无构建工具，部署简单 |
| 样式方案 | 原生 CSS + CSS 变量 | Tailwind | 无工具链依赖，主题切换用变量实现 |
| Token 计数 | tiktoken cl100k_base | 字符数估算 / sentencepiece | 精度够用，中文支持好，一行代码 |
| 数据初始化 | Django data migration | 独立脚本 / fixtures | `migrate` 一条命令搞定，不需要额外步骤 |
| 后台任务 | 无（同步线程） | Celery / Redis | 本地单用户场景不需要任务队列 |

---

## 🗂 Patterns — 可复用代码片段

> 以下是本项目中纯手写、无库依赖的通用模式，复制粘贴即用。

---

### Pattern 1 · 列表项的置顶 + 删除（Vanilla JS + REST API）

不需要任何库。核心是：操作按钮藏在 hover 里，点击调 API，完成后重新拉列表。

**后端（Django Ninja）**
```python
# 置顶 / 取消置顶
@api.patch("/conversations/{conv_id}")
def patch_conversation(request, conv_id: str, payload: ConversationPatch):
    conv = Conversation.objects.filter(id=conv_id).first()
    if payload.is_pinned is not None:
        conv.is_pinned = payload.is_pinned
    conv.save()
    return {"id": str(conv.id), "is_pinned": conv.is_pinned}

# 删除（级联删除子记录）
@api.delete("/conversations/{conv_id}", response={204: None})
def delete_conversation(request, conv_id: str):
    Conversation.objects.filter(id=conv_id).delete()
    return 204, None
```

**前端 HTML 结构**
```html
<!-- hover 时才显示操作按钮，用 CSS 控制 -->
<div class="list-item">
  <span class="item-title">对话标题</span>
  <div class="item-actions">                          <!-- 默认 display:none -->
    <button data-action="pin">↑</button>
    <button data-action="delete">✕</button>
  </div>
</div>
```

**前端 CSS（hover 显隐）**
```css
.item-actions          { display: none; }
.list-item:hover .item-actions { display: flex; }
```

**前端 JS（事件委托 + fetch）**
```javascript
// 构建列表项时绑定按钮
function buildItem(item) {
  const el = document.createElement('div');
  el.className = 'list-item';
  el.innerHTML = `
    <span class="item-title">${item.title}</span>
    <div class="item-actions">
      <button data-action="pin">${item.is_pinned ? '↓' : '↑'}</button>
      <button data-action="delete">✕</button>
    </div>`;

  // 置顶按钮
  el.querySelector('[data-action="pin"]').addEventListener('click', async e => {
    e.stopPropagation();   // 防止冒泡触发父元素的点击事件
    await fetch(`/api/conversations/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_pinned: !item.is_pinned }),
    });
    loadList();            // 重新拉列表
  });

  // 删除按钮
  el.querySelector('[data-action="delete"]').addEventListener('click', async e => {
    e.stopPropagation();
    if (!confirm(`删除「${item.title}」？`)) return;
    await fetch(`/api/conversations/${item.id}`, { method: 'DELETE' });
    loadList();
  });

  return el;
}
```

**要点**
- `e.stopPropagation()` 必须加，否则点按钮会同时触发父元素的选中逻辑
- 操作完直接重拉列表，不手动操作 DOM，简单不出错
- `confirm()` 够用，不需要引入 Modal 组件来确认删除
