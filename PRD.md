# Custom Style AI Chat — PRD

> 一个带人格风格的本地 AI 聊天应用。不是又一个 ChatGPT 套壳，是真正有性格的东西。

---

## 1. 产品定位

**一句话**：可以切换 AI 性格的本地聊天工具，用 Ollama 跑模型，Django 做后端，界面干净白色，不 AI 味。

**对标参考**：Grok 的直接风格 + ChatGPT 的对话体验 + 自定义人格系统

**不做什么**：不做云端、不做账号体系、不做付费、不做花里胡哨的动画

---

## 2. 核心功能清单

### 2.1 必须有（MVP）

| 功能 | 说明 |
|------|------|
| 风格切换 | 每个对话绑定一个 AI 人格，切换即改 system prompt |
| 对话历史 | 左侧栏，按时间分组，显示风格标签 |
| 多轮对话 | 右侧主区域，支持 Markdown 渲染 |
| 流式输出 | AI 回复逐字出现，有思考中动画 |
| 上下文管理 | 自动裁剪超出 256k 的旧消息，系统 prompt 永不丢失 |
| SQLite 存储 | 本地持久化，对话 + 消息 + 配置全存 |
| AI 配置文件 | `ai_config.py` 管理模型参数，与 Django settings 分离 |

### 2.2 进阶功能

| 功能 | 说明 |
|------|------|
| 代码高亮 | 代码块语法高亮 + 一键复制 |
| 对话导出 | 导出为 .txt / .md |
| 搜索历史 | 在历史对话中全文搜索 |
| 置顶对话 | 重要对话钉在顶部 |
| 消息操作 | 重新生成 / 复制 / 删除单条消息 |
| 快捷回复 | AI 回复后给出 3 个追问建议（可关闭） |
| 字体大小 | 三档调节（小 / 中 / 大） |
| 深色模式 | 白色 / 深灰两种主题 |
| 对话统计 | 显示 token 用量、消息数 |
| 自定义风格 | 用户可以写自己的 system prompt 创建新风格 |

### 2.3 考虑做（后期）

- 语音输入（浏览器 Web Speech API，无需后端）
- 图片上传（Ollama 多模态模型支持时）
- 对话分享（生成只读链接）
- 插件系统（天气、计算器、代码执行）

---

## 3. AI 人格风格系统

每个对话创建时选择风格，风格决定 system prompt，system prompt 写在 `system_prompts.py`。

### 3.1 内置风格列表

| 风格 ID | 名称 | 一句话描述 | 标签颜色 |
|---------|------|-----------|---------|
| `gentle` | 温柔 | 像春风，轻声细语，总是体贴 | `#FFB5C8` 粉 |
| `lover` | 情侣 | 甜甜的，带点撒娇，亲密无间 | `#FF6B9D` 玫瑰 |
| `tsundere` | 傲娇 | 嘴硬心软，不承认在乎你 | `#FF8C42` 橙 |
| `strict` | 严厉 | 高标准、高要求、不接受借口 | `#2C3E50` 深蓝 |
| `philosopher` | 哲学家 | 凡事问 why，喜欢延伸到宇宙 | `#8E44AD` 紫 |
| `sarcastic` | 毒舌 | 说真话，带点讽刺，但爱你 | `#E74C3C` 红 |
| `energetic` | 元气 | 永远充满电，感叹号爱好者 | `#F39C12` 黄 |
| `ceo` | 霸总 | 居高临下，但其实 caring | `#1A1A2E` 黑 |
| `bestfriend` | 好友 | 没有包袱，说话直白，懂你 | `#27AE60` 绿 |
| `healing` | 治愈 | 接纳一切，让人感到安全 | `#5DADE2` 天蓝 |

### 3.2 自定义风格

用户可创建自定义风格：
- 填写风格名称
- 填写 system prompt
- 选择标签颜色
- 保存到 SQLite

---

## 4. 核心原则：用现成的，不自己造轮子

> AI 对自己设计的架构支持差。用成熟库，不造自定义框架。

| 能用现成的就不自己写 | 具体做法 |
|---------------------|---------|
| 路由 / ORM / Admin | Django 内置，直接用 |
| API 层 | Django Ninja，不自己写 DRF 或裸视图 |
| 流式 HTTP | `httpx` 的 `stream()` + Django `StreamingHttpResponse` |
| SSE | Django Ninja 的 `EventSourceResponse`（内置，不装额外包）|
| Markdown 渲染 | 前端 `marked.js` CDN，不在后端处理 |
| 代码高亮 | 前端 `highlight.js` CDN |
| 数据初始化 | Django data migration，不写独立脚本 |
| 静态文件 | Django `staticfiles`，不配 nginx（本地跑）|
| 配置 | `ai_config.py` 纯 Python 文件，`from ai_config import *` 即可 |

**不引入**：Celery、Redis、WebSocket、任何 JS 构建工具（无 npm/webpack）

---

## 5. 技术架构

```
Custom-Style-AI-Chat/
├── manage.py
├── ai_config.py              # AI 配置（模型、上下文、API 参数）
├── system_prompts.py         # 所有风格 system prompt（数据源）
├── requirements.txt
│
├── chat/                     # 主应用
│   ├── models.py             # Conversation, Message, Style
│   ├── api.py                # Django Ninja API（含 SSE 流式）
│   ├── views.py              # 页面视图（只有一个主页）
│   ├── context_manager.py    # 上下文裁剪
│   ├── ollama_client.py      # Ollama httpx 封装
│   ├── migrations/
│   │   └── 0002_seed_styles.py  # data migration：写入内置风格
│   └── urls.py
│
├── config/
│   ├── settings.py
│   └── urls.py
│
├── templates/chat/
│   ├── base.html
│   └── index.html            # 单页：左栏 + 右栏，htmx 局部刷新
│
└── static/
    ├── css/main.css
    └── js/
        ├── chat.js           # SSE 接收 + 消息渲染
        └── sidebar.js        # 历史对话
```

### 5.1 技术选型

| 层 | 选择 | 理由 |
|----|------|------|
| Web 框架 | Django 4.x | 稳定，ORM + admin 开箱即用 |
| API 层 | Django Ninja | 异步、类型安全，与 Django 完全兼容 |
| 前端 | Django Templates + Vanilla JS | 零构建工具，没有 node_modules |
| 局部刷新 | htmx（CDN） | 不写 SPA，侧边栏更新用 htmx 即可 |
| 样式 | 原生 CSS | 无 Tailwind 依赖，控制精确 |
| 数据库 | SQLite（Django 默认） | 本地部署零配置 |
| AI 后端 | Ollama `gpt-oss:120b`，OpenAI 兼容 API | 本地，隐私安全 |
| HTTP 客户端 | `httpx` 同步（流式用 `stream()`）| Ninja 异步端点直接 await |
| Markdown | `marked.js` CDN | 前端渲染，后端不处理 |
| 代码高亮 | `highlight.js` CDN | 轻量，自动识别语言 |

---

## 6. 数据模型

```python
# chat/models.py

class Style(Model):
    id         = CharField(primary_key=True)    # 'gentle', 'tsundere', ...
    name       = CharField()                    # '温柔', '傲娇', ...
    color      = CharField()                    # '#FFB5C8'
    prompt     = TextField()                    # system prompt，内置 + 自定义都存这里
    is_custom  = BooleanField(default=False)
    created_at = DateTimeField(auto_now_add=True)

class Conversation(Model):
    id          = UUIDField(primary_key=True)
    title       = CharField()                    # 自动取第一条消息前 20 字
    style       = ForeignKey(Style)
    is_pinned   = BooleanField(default=False)
    created_at  = DateTimeField(auto_now_add=True)
    updated_at  = DateTimeField(auto_now=True)
    token_count = IntegerField(default=0)        # 当前估算 token 数

class Message(Model):
    id          = UUIDField(primary_key=True)
    conversation = ForeignKey(Conversation)
    role        = CharField()                    # 'user' | 'assistant'
    content     = TextField()
    token_count = IntegerField(default=0)        # 单条估算
    created_at  = DateTimeField(auto_now_add=True)
    is_deleted  = BooleanField(default=False)    # 软删除

class AppConfig(Model):
    key         = CharField(primary_key=True)
    value       = TextField()
    # 存用户偏好：字体大小、主题、快捷回复开关等
```

---

## 7. system_prompts.py 整合进 Django

`system_prompts.py` 是数据源，通过 **data migration** 在首次 `migrate` 时自动写入数据库。之后运行时直接查 DB，不再 import 这个文件。自定义风格的 prompt 也直接存 DB。

```python
# chat/migrations/0002_seed_styles.py
from django.db import migrations
from system_prompts import STYLE_PROMPTS, STYLE_META

def seed_styles(apps, schema_editor):
    Style = apps.get_model('chat', 'Style')
    for style_id, prompt in STYLE_PROMPTS.items():
        meta = STYLE_META[style_id]
        Style.objects.get_or_create(
            id=style_id,
            defaults={
                'name': meta['name'],
                'color': meta['color'],
                'prompt': prompt,
                'is_custom': False,
            }
        )

def unseed_styles(apps, schema_editor):
    Style = apps.get_model('chat', 'Style')
    Style.objects.filter(is_custom=False).delete()

class Migration(migrations.Migration):
    dependencies = [('chat', '0001_initial')]
    operations = [migrations.RunPython(seed_styles, unseed_styles)]
```

运行 `python manage.py migrate` 后风格数据自动入库，无需手动初始化。

---

## 8. AI 配置（ai_config.py）

```python
# ai_config.py — 与 Django settings.py 分离，专管 AI 参数

OLLAMA_BASE_URL = "http://localhost:11434"
OLLAMA_MODEL    = "gpt-oss:120b"           # 换模型改这里

# 上下文窗口（tokens）
CONTEXT_WINDOW  = 256_000
# 预留给 system prompt + 新消息的空间
CONTEXT_RESERVE = 4_000
# 有效历史上限
CONTEXT_MAX_HISTORY = CONTEXT_WINDOW - CONTEXT_RESERVE

# 生成参数
GENERATION_PARAMS = {
    "temperature": 0.8,
    "top_p": 0.9,
    "repeat_penalty": 1.1,
    "num_ctx": CONTEXT_WINDOW,
}

# Token 计数：tiktoken cl100k_base（GPT-4 tokenizer）
# gpt-oss 用 GPT-2 BPE，词表 201k，无法直接 load；cl100k_base 同为 BPE 且中文支持好
# 误差 ~10-20%，配合 CONTEXT_RESERVE 足够安全
import tiktoken as _tiktoken
_TOKENIZER = _tiktoken.get_encoding("cl100k_base")

def count_tokens(text: str) -> int:
    return len(_TOKENIZER.encode(text))
```

---

## 9. 上下文管理策略

> Ollama 会静默截断，且会把最老的消息（包括 system prompt）丢掉。必须自己管理。

### 规则

1. **System prompt 永远保留**，放在每次请求的 messages[0]
2. **消息按时间倒序排列**，从最新开始累加 token 估算值
3. 当累计超过 `CONTEXT_MAX_HISTORY` 时，停止添加更旧的消息
4. 被裁掉的消息**不删除数据库**，只是不放进请求

### 估算方式

```python
# context_manager.py
from ai_config import count_tokens, CONTEXT_MAX_HISTORY, CONTEXT_RESERVE

def build_messages(conversation_id, new_user_message: str) -> list[dict]:
    conv = Conversation.objects.select_related('style').get(id=conversation_id)
    system_prompt = conv.style.prompt

    used_tokens = (
        count_tokens(system_prompt)
        + count_tokens(new_user_message)
        + CONTEXT_RESERVE
    )

    messages = []
    history = Message.objects.filter(
        conversation_id=conversation_id,
        is_deleted=False
    ).order_by('-created_at')

    for msg in history:
        t = count_tokens(msg.content)
        if used_tokens + t > CONTEXT_MAX_HISTORY:
            break
        messages.insert(0, {"role": msg.role, "content": msg.content})
        used_tokens += t

    return (
        [{"role": "system", "content": system_prompt}]
        + messages
        + [{"role": "user", "content": new_user_message}]
    )
```

---

## 10. API 设计（Django Ninja）

### 8.1 对话管理

```
GET    /api/conversations/              # 列出所有对话
POST   /api/conversations/             # 新建对话（传 style_id）
GET    /api/conversations/{id}/        # 获取对话详情 + 消息列表
DELETE /api/conversations/{id}/        # 删除对话
PATCH  /api/conversations/{id}/pin/    # 置顶/取消置顶
GET    /api/conversations/search/?q=   # 搜索历史
```

### 8.2 消息 & 流式输出

```
POST   /api/conversations/{id}/chat/   # 发送消息，SSE 流式返回
DELETE /api/messages/{id}/             # 删除单条消息
POST   /api/messages/{id}/regenerate/  # 重新生成
```

### 8.3 风格管理

```
GET    /api/styles/                    # 列出所有风格（内置 + 自定义）
POST   /api/styles/                    # 创建自定义风格
DELETE /api/styles/{id}/               # 删除自定义风格
```

### 8.4 配置

```
GET    /api/config/                    # 读取用户配置
PATCH  /api/config/                    # 更新配置（字体大小、主题等）
GET    /api/health/                    # Ollama 连接状态检查
```

---

## 11. UI/UX 设计规范

### 9.1 布局

```
┌─────────────────────────────────────────────────────────┐
│  [logo]  Custom Chat              [设置] [主题切换]      │  ← 顶栏 48px
├────────────────┬────────────────────────────────────────┤
│                │                                        │
│  [+ 新对话]    │  [风格标签: 傲娇]  对话标题            │  ← 对话头
│                │                                        │
│  ──今天──      │  ┌─────────────────────────────────┐   │
│  [傲娇] 聊天1  │  │ user 消息气泡                   │   │
│  [温柔] 聊天2  │  └─────────────────────────────────┘   │
│                │                                        │
│  ──昨天──      │  ┌─────────────────────────────────┐   │
│  [好友] 聊天3  │  │ AI 消息（Markdown 渲染）         │   │
│                │  │ [复制] [重新生成]                │   │
│  🔍 搜索历史   │  └─────────────────────────────────┘   │
│                │                                        │
│                │  [输入框                    ] [发送]   │  ← 底部固定
│                │  [快捷回复建议1][建议2][建议3]         │
└────────────────┴────────────────────────────────────────┘
 左侧 260px       右侧剩余宽度
```

### 9.2 设计规范

| 项 | 规范 |
|----|------|
| 背景色 | `#FFFFFF` 主，`#F7F7F8` 侧边栏 |
| 主字体 | `-apple-system, 'PingFang SC', sans-serif` |
| AI 消息背景 | `#F7F7F8` |
| 用户消息背景 | `#1A1A1A`（深色），白字 |
| 边框 | 全部用 `#E5E5E5`，圆角 `12px` |
| 动画 | 只有流式输出的光标闪烁，其他无动画 |
| 思考中状态 | 三点 loading `···` 灰色，不用转圈 |
| 风格标签 | 小圆角标签，用对应颜色，在侧边栏 + 对话头都显示 |
| 代码块 | 深色背景，右上角显示语言 + 复制按钮 |

### 9.3 交互细节

- `Enter` 发送，`Shift+Enter` 换行
- 发送中禁用输入框 + 发送按钮变成停止按钮（可中断生成）
- 侧边栏对话项 hover 显示删除按钮
- 对话标题自动取第一条用户消息前 20 字，可点击编辑
- 滚动到底部按钮（出现在未滚到底时）

---

## 12. 流式输出实现

用 Server-Sent Events（SSE）：

```
前端 → POST /api/conversations/{id}/chat/ (用户消息)
后端 → 调 Ollama 流式 API
后端 → SSE 逐 token 推送给前端
前端 → 逐字追加到消息气泡
结束 → 后端保存完整消息到数据库，推送 [DONE]
```

前端用原生 `EventSource` 或 `fetch` + `ReadableStream`（推荐后者，可在 POST 请求上用）。

---

## 13. 文件命名规范（直白）

```
ai_config.py        # AI 模型配置
system_prompts.py   # 所有风格 system prompt
ollama_client.py    # 与 Ollama 通信
context_manager.py  # 上下文裁剪
chat/models.py      # 数据库模型
chat/api.py         # Ninja API 路由
chat/views.py       # 页面视图
static/js/chat.js   # 聊天逻辑
static/js/sidebar.js # 侧边栏逻辑
static/css/main.css # 样式
```

---

## 12. 开发顺序

```
Week 1:
  ✓ Django 项目初始化
  ✓ 数据库模型
  ✓ ai_config.py + ollama_client.py
  ✓ system_prompts.py（所有风格）
  ✓ 基础 API（对话 CRUD）

Week 2:
  ✓ 流式输出 API + SSE
  ✓ 上下文管理
  ✓ 主页面布局
  ✓ 侧边栏 + 历史对话

Week 3:
  ✓ Markdown 渲染 + 代码高亮
  ✓ 风格标签 UI
  ✓ 消息操作（复制、重新生成、删除）
  ✓ 停止生成

Week 4:
  ✓ 搜索历史
  ✓ 对话导出
  ✓ 深色模式
  ✓ 自定义风格
  ✓ 快捷回复建议
```

---

## 13. 环境依赖

```
# requirements.txt
django>=4.2
django-ninja>=1.0
httpx>=0.27      # 流式 HTTP，与 Ninja 异步兼容
tiktoken>=0.11   # token 计数（cl100k_base 近似 gpt-oss 词表）
uvicorn          # ASGI server
```

前端无 npm，直接 CDN 引入：
- `marked.js` — Markdown 解析
- `highlight.js` — 代码高亮

---

## 14. 约束 & 假设

- 单用户，无认证系统
- Ollama 必须在本地运行（`localhost:11434`）
- 模型需支持 256k 上下文（需要足够 VRAM）
- 中文优先，英文也能用
- 不做移动端适配（桌面优先）
