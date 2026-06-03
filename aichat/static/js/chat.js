/**
 * chat.js — 前端主逻辑
 * 管理侧边栏对话列表、消息发送（SSE 流式）、Markdown 渲染
 */

// ── 全局状态 ─────────────────────────────────────────────
const state = {
  currentConvId: null,   // 当前打开的对话 ID
  isStreaming:   false,  // 是否正在生成
  abortCtrl:     null,   // AbortController，用于停止生成
  styles:        [],     // 所有风格列表（首次加载后缓存）
};

// ── DOM 引用 ─────────────────────────────────────────────
const $ = id => document.getElementById(id);

const dom = {
  convList:      $('conv-list'),
  emptyState:    $('empty-state'),
  chatHeader:    $('chat-header'),
  headerBadge:   $('header-badge'),
  headerTitle:   $('header-title'),
  messagesWrap:  $('messages-wrap'),
  messagesList:  $('messages-list'),
  inputArea:     $('input-area'),
  msgInput:      $('msg-input'),
  sendBtn:       $('send-btn'),
  scrollBtn:     $('scroll-btn'),
  suggestions:   $('suggestions'),
  searchInput:   $('search-input'),
  newChatBtn:    $('new-chat-btn'),
  modal:         $('new-chat-modal'),
  modalClose:    $('modal-close'),
  modalCancel:   $('modal-cancel'),
  styleGrid:     $('style-grid'),
  themeBtn:      $('theme-btn'),
  healthDot:     $('health-dot'),
  exportBtn:     $('export-btn'),
};

// ── marked.js 配置 ────────────────────────────────────────
marked.setOptions({ breaks: true, gfm: true });

// 自定义代码块渲染：加深色头部 + 复制按钮
const renderer = new marked.Renderer();
renderer.code = function(code, lang) {
  // marked 新版 code 参数可能是对象
  if (typeof code === 'object') { lang = code.lang; code = code.text; }
  const language = lang || 'plaintext';
  let highlighted = code;
  try {
    if (hljs.getLanguage(language)) {
      highlighted = hljs.highlight(code, { language }).value;
    } else {
      highlighted = hljs.highlightAuto(code).value;
    }
  } catch (_) {}
  const escapedCode = code.replace(/`/g, '&#96;');
  return `
    <div class="code-block">
      <div class="code-block-header">
        <span class="code-lang">${language}</span>
        <button class="code-copy-btn" onclick="copyCode(this, \`${escapedCode}\`)">复制</button>
      </div>
      <pre><code class="hljs language-${language}">${highlighted}</code></pre>
    </div>`;
};
marked.use({ renderer });

// ── API 工具函数 ──────────────────────────────────────────

async function api(method, path, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
  };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(`/api${path}`, opts);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  if (r.status === 204) return null;
  return r.json();
}

// ── 初始化 ────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  setupMarkdownConfig();
  setupEventListeners();
  loadConversations();
  checkHealth();
  setInterval(checkHealth, 30_000);  // 每 30 秒检查一次 Ollama 状态
});

function setupMarkdownConfig() {
  // highlight.js 深色主题跟随 data-theme
  syncHljsTheme();
}

// ── 事件绑定 ─────────────────────────────────────────────

function setupEventListeners() {
  // 发送 / 停止按钮
  dom.sendBtn.addEventListener('click', onSendOrStop);

  // 输入框：Enter 发送，Shift+Enter 换行，自动高度
  dom.msgInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSendOrStop();
    }
  });
  dom.msgInput.addEventListener('input', autoResizeTextarea);

  // 新建对话
  dom.newChatBtn.addEventListener('click', openNewChatModal);

  // Modal 关闭
  dom.modalClose.addEventListener('click', closeModal);
  dom.modalCancel.addEventListener('click', closeModal);
  dom.modal.addEventListener('click', e => { if (e.target === dom.modal) closeModal(); });

  // 风格卡片点击
  dom.styleGrid.addEventListener('click', e => {
    const card = e.target.closest('.style-card');
    if (!card) return;
    dom.styleGrid.querySelectorAll('.style-card').forEach(c => c.classList.remove('selected'));
    card.classList.add('selected');
    createConversation(card.dataset.id, card.dataset.name, card.dataset.color);
  });

  // 搜索
  let searchTimer;
  dom.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadConversations(dom.searchInput.value), 300);
  });

  // 滚动到底部按钮
  dom.scrollBtn.addEventListener('click', scrollToBottom);

  // 消息区滚动：判断是否显示「滚到底部」按钮
  dom.messagesWrap.addEventListener('scroll', updateScrollBtn);

  // 对话标题：点击可编辑，失焦保存
  dom.headerTitle.addEventListener('click', () => {
    dom.headerTitle.contentEditable = 'true';
    dom.headerTitle.focus();
  });
  dom.headerTitle.addEventListener('blur', async () => {
    dom.headerTitle.contentEditable = 'false';
    const newTitle = dom.headerTitle.textContent.trim();
    if (state.currentConvId && newTitle) {
      await api('PATCH', `/conversations/${state.currentConvId}`, { title: newTitle });
      loadConversations();
    }
  });
  dom.headerTitle.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); dom.headerTitle.blur(); }
  });

  // 导出对话
  dom.exportBtn.addEventListener('click', exportConversation);

  // 主题切换
  dom.themeBtn.addEventListener('click', toggleTheme);
}

// ── 健康检查 ─────────────────────────────────────────────

async function checkHealth() {
  try {
    const data = await api('GET', '/health');
    const online = data.chat_model && data.title_model;
    dom.healthDot.className = 'health-dot ' + (online ? 'online' : 'offline');
    dom.healthDot.title = online ? '模型在线' : `聊天:${data.chat_model ? '✓' : '✗'}  标题:${data.title_model ? '✓' : '✗'}`;
  } catch {
    dom.healthDot.className = 'health-dot offline';
    dom.healthDot.title = 'Ollama 离线';
  }
}

// ── 侧边栏：对话列表 ──────────────────────────────────────

async function loadConversations(q = '') {
  try {
    const convs = await api('GET', `/conversations${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    renderConvList(convs);
  } catch (e) {
    console.error('加载对话列表失败', e);
  }
}

function renderConvList(convs) {
  dom.convList.innerHTML = '';
  if (!convs.length) {
    dom.convList.innerHTML = '<p style="color:var(--text-sub);font-size:13px;padding:16px 8px;">暂无对话</p>';
    return;
  }

  // 按日期分组
  const groups = {};
  convs.forEach(c => {
    const label = dateLabel(c.updated_at);
    if (!groups[label]) groups[label] = [];
    groups[label].push(c);
  });

  Object.entries(groups).forEach(([label, items]) => {
    const groupEl = document.createElement('div');
    groupEl.innerHTML = `<div class="conv-group-label">${label}</div>`;
    items.forEach(c => groupEl.appendChild(buildConvItem(c)));
    dom.convList.appendChild(groupEl);
  });
}

function buildConvItem(conv) {
  const el = document.createElement('div');
  el.className = 'conv-item' + (conv.id === state.currentConvId ? ' active' : '');
  el.dataset.id = conv.id;
  el.innerHTML = `
    <span class="conv-badge" style="background:${conv.style.color}">${escHtml(conv.style.name)}</span>
    <span class="conv-title">${escHtml(conv.title)}</span>
    ${conv.is_pinned ? '<span class="conv-pin">📌</span>' : ''}
    <div class="conv-actions">
      <button class="conv-action-btn" data-action="pin"   title="${conv.is_pinned ? '取消置顶' : '置顶'}">
        ${conv.is_pinned ? '↓' : '↑'}
      </button>
      <button class="conv-action-btn" data-action="delete" title="删除">✕</button>
    </div>
  `;

  // 点击对话项
  el.addEventListener('click', e => {
    if (e.target.closest('.conv-actions')) return;
    selectConversation(conv);
  });

  // 操作按钮
  el.querySelector('[data-action="pin"]').addEventListener('click', async e => {
    e.stopPropagation();
    await api('PATCH', `/conversations/${conv.id}`, { is_pinned: !conv.is_pinned });
    loadConversations(dom.searchInput.value);
  });
  el.querySelector('[data-action="delete"]').addEventListener('click', async e => {
    e.stopPropagation();
    if (!confirm(`删除「${conv.title}」？`)) return;
    await api('DELETE', `/conversations/${conv.id}`);
    if (state.currentConvId === conv.id) showEmptyState();
    loadConversations(dom.searchInput.value);
  });

  return el;
}

function dateLabel(isoStr) {
  const d = new Date(isoStr);
  const now = new Date();
  const diff = (now - d) / 86400000;  // 天数差
  if (diff < 1) return '今天';
  if (diff < 2) return '昨天';
  if (diff < 7) return '本周';
  return '更早';
}

// ── 选中对话，加载消息 ───────────────────────────────────

async function selectConversation(conv) {
  state.currentConvId = conv.id;
  showChatArea(conv);
  dom.convList.querySelectorAll('.conv-item').forEach(el => {
    el.classList.toggle('active', el.dataset.id === conv.id);
  });

  try {
    const data = await api('GET', `/conversations/${conv.id}`);
    dom.messagesList.innerHTML = '';
    data.messages.forEach(m => appendMessage(m.role, m.content, m.id, false));
    scrollToBottom(true);
  } catch (e) {
    console.error('加载消息失败', e);
  }
}

// ── 新建对话 Modal ────────────────────────────────────────

function openNewChatModal() {
  dom.modal.classList.remove('hidden');
}

function closeModal() {
  dom.modal.classList.add('hidden');
  dom.styleGrid.querySelectorAll('.style-card').forEach(c => c.classList.remove('selected'));
}

async function createConversation(styleId, styleName, styleColor) {
  closeModal();
  try {
    const conv = await api('POST', '/conversations', { style_id: styleId });
    await loadConversations();
    // 构造一个临时 conv 对象传给 selectConversation
    showChatArea({ id: conv.id, title: conv.title, style: { id: styleId, name: styleName, color: styleColor } });
    state.currentConvId = conv.id;
    dom.messagesList.innerHTML = '';
    dom.convList.querySelectorAll('.conv-item').forEach(el => {
      el.classList.toggle('active', el.dataset.id === conv.id);
    });
  } catch (e) {
    alert('创建对话失败：' + e.message);
  }
}

// ── 显示 / 隐藏聊天区 ────────────────────────────────────

function showEmptyState() {
  state.currentConvId = null;
  dom.emptyState.classList.remove('hidden');
  dom.chatHeader.classList.add('hidden');
  dom.messagesWrap.classList.add('hidden');
  dom.inputArea.classList.add('hidden');
}

function showChatArea(conv) {
  dom.emptyState.classList.add('hidden');
  dom.chatHeader.classList.remove('hidden');
  dom.messagesWrap.classList.remove('hidden');
  dom.inputArea.classList.remove('hidden');

  // 更新对话头
  dom.headerBadge.textContent = conv.style.name;
  dom.headerBadge.style.background = conv.style.color;
  dom.headerTitle.textContent = conv.title;

  dom.suggestions.classList.add('hidden');
  dom.msgInput.focus();
}

// ── 发送消息 / 停止生成 ──────────────────────────────────

function onSendOrStop() {
  if (state.isStreaming) {
    stopGeneration();
  } else {
    const content = dom.msgInput.value.trim();
    if (content && state.currentConvId) sendMessage(content);
  }
}

function stopGeneration() {
  if (state.abortCtrl) state.abortCtrl.abort();
}

async function sendMessage(content) {
  dom.msgInput.value = '';
  dom.msgInput.style.height = 'auto';
  dom.suggestions.classList.add('hidden');

  // 立刻显示用户消息
  appendMessage('user', content, null, false);
  scrollToBottom();

  // 显示思考中动画
  const thinkingEl = appendThinking();
  setStreaming(true);

  let fullContent = '';
  let aiMsgEl = null;

  try {
    state.abortCtrl = new AbortController();
    const resp = await fetch(`/api/conversations/${state.currentConvId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
      signal: state.abortCtrl.signal,
    });

    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';

    // 第一个 token 到来时把思考动画换成真实气泡
    let firstToken = true;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buf += decoder.decode(value, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop();  // 最后一段可能不完整，留到下次

      for (const part of parts) {
        if (!part.startsWith('data: ')) continue;
        let data;
        try { data = JSON.parse(part.slice(6)); } catch { continue; }

        if (data.error) throw new Error(data.error);

        if (data.token) {
          if (firstToken) {
            thinkingEl.remove();
            aiMsgEl = appendStreamMessage();
            firstToken = false;
          }
          fullContent += data.token;
          updateStreamMessage(aiMsgEl, fullContent);
          scrollToBottom();
        }

        if (data.done) {
          // 渲染完整 Markdown
          if (aiMsgEl) finalizeMessage(aiMsgEl, fullContent);
          // 第一次回复完成后用 TITLE_MODEL 生成标题
          await autoGenerateTitle();
          await loadConversations();  // 刷新侧边栏
        }
      }
    }
  } catch (e) {
    if (e.name === 'AbortError') {
      // 用户主动停止，保留已生成的内容
      if (aiMsgEl) finalizeMessage(aiMsgEl, fullContent);
    } else {
      thinkingEl?.remove();
      showErrorMsg(e.message);
    }
  } finally {
    setStreaming(false);
  }
}

// ── 消息渲染工具 ─────────────────────────────────────────

function appendMessage(role, content, msgId, scroll = true) {
  const wrap = document.createElement('div');
  wrap.className = `message ${role}`;
  if (msgId) wrap.dataset.msgId = msgId;

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';

  if (role === 'assistant') {
    bubble.classList.add('md-body');
    bubble.innerHTML = marked.parse(content);
    // 应用 highlight.js（如果 marked 没处理的代码块）
    bubble.querySelectorAll('pre code').forEach(el => hljs.highlightElement(el));
  } else {
    bubble.textContent = content;
  }

  const actions = buildMessageActions(role, msgId, content);
  wrap.appendChild(bubble);
  wrap.appendChild(actions);
  dom.messagesList.appendChild(wrap);

  if (scroll) scrollToBottom();
  return wrap;
}

function buildMessageActions(role, msgId, content) {
  const div = document.createElement('div');
  div.className = 'message-actions';

  const copyBtn = document.createElement('button');
  copyBtn.className = 'msg-action-btn';
  copyBtn.textContent = '复制';
  copyBtn.onclick = () => copyText(content, copyBtn);
  div.appendChild(copyBtn);

  if (role === 'assistant' && msgId) {
    const regenBtn = document.createElement('button');
    regenBtn.className = 'msg-action-btn';
    regenBtn.textContent = '重新生成';
    regenBtn.onclick = () => regenerateMessage(msgId, regenBtn.closest('.message'));
    div.appendChild(regenBtn);

    const delBtn = document.createElement('button');
    delBtn.className = 'msg-action-btn';
    delBtn.textContent = '删除';
    delBtn.onclick = async () => {
      await api('DELETE', `/messages/${msgId}`);
      div.closest('.message').remove();
    };
    div.appendChild(delBtn);
  }

  return div;
}

function appendThinking() {
  const wrap = document.createElement('div');
  wrap.className = 'message assistant';
  wrap.innerHTML = `
    <div class="message-bubble">
      <div class="thinking-dots">
        <span></span><span></span><span></span>
      </div>
    </div>`;
  dom.messagesList.appendChild(wrap);
  scrollToBottom();
  return wrap;
}

function appendStreamMessage() {
  const wrap = document.createElement('div');
  wrap.className = 'message assistant';
  wrap.innerHTML = `<div class="message-bubble md-body stream-cursor"></div><div class="message-actions"></div>`;
  dom.messagesList.appendChild(wrap);
  return wrap;
}

function updateStreamMessage(el, content) {
  // 流式阶段直接显示纯文本（加光标），避免每个 token 都解析 Markdown 带来的抖动
  const bubble = el.querySelector('.message-bubble');
  bubble.textContent = content;
}

function finalizeMessage(el, content) {
  // 流结束，渲染完整 Markdown
  const bubble = el.querySelector('.message-bubble');
  bubble.classList.remove('stream-cursor');
  bubble.innerHTML = marked.parse(content);
  bubble.querySelectorAll('pre code').forEach(b => hljs.highlightElement(b));

  // 补充操作按钮（此时没有 msgId，刷新对话列表后才有，简化为只加复制）
  const actions = el.querySelector('.message-actions');
  const copyBtn = document.createElement('button');
  copyBtn.className = 'msg-action-btn';
  copyBtn.textContent = '复制';
  copyBtn.onclick = () => copyText(content, copyBtn);
  actions.appendChild(copyBtn);
}

function showErrorMsg(msg) {
  const el = document.createElement('div');
  el.className = 'message assistant';
  el.innerHTML = `<div class="message-bubble" style="color:#ff3b30">⚠ ${escHtml(msg)}</div>`;
  dom.messagesList.appendChild(el);
  scrollToBottom();
}

// ── 重新生成 ─────────────────────────────────────────────

async function regenerateMessage(msgId, msgEl) {
  if (state.isStreaming) return;
  msgEl.remove();

  const thinkingEl = appendThinking();
  setStreaming(true);
  let fullContent = '';
  let aiMsgEl = null;

  try {
    state.abortCtrl = new AbortController();
    const resp = await fetch(`/api/messages/${msgId}/regenerate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: state.abortCtrl.signal,
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let firstToken = true;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop();
      for (const part of parts) {
        if (!part.startsWith('data: ')) continue;
        let data;
        try { data = JSON.parse(part.slice(6)); } catch { continue; }
        if (data.token) {
          if (firstToken) { thinkingEl.remove(); aiMsgEl = appendStreamMessage(); firstToken = false; }
          fullContent += data.token;
          updateStreamMessage(aiMsgEl, fullContent);
          scrollToBottom();
        }
        if (data.done && aiMsgEl) finalizeMessage(aiMsgEl, fullContent);
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') { thinkingEl?.remove(); showErrorMsg(e.message); }
    else if (aiMsgEl) finalizeMessage(aiMsgEl, fullContent);
  } finally {
    setStreaming(false);
  }
}

// ── UI 状态控制 ──────────────────────────────────────────

function setStreaming(on) {
  state.isStreaming = on;
  dom.sendBtn.textContent = on ? '停止' : '发送';
  dom.sendBtn.classList.toggle('stop', on);
  dom.msgInput.disabled = on;
}

function autoResizeTextarea() {
  dom.msgInput.style.height = 'auto';
  dom.msgInput.style.height = Math.min(dom.msgInput.scrollHeight, 200) + 'px';
}

function scrollToBottom(instant = false) {
  const wrap = dom.messagesWrap;
  wrap.scrollTo({ top: wrap.scrollHeight, behavior: instant ? 'instant' : 'smooth' });
}

function updateScrollBtn() {
  const wrap = dom.messagesWrap;
  const atBottom = wrap.scrollHeight - wrap.scrollTop - wrap.clientHeight < 60;
  dom.scrollBtn.classList.toggle('hidden', atBottom);
}

// ── 复制工具 ─────────────────────────────────────────────

function copyText(text, btn) {
  navigator.clipboard.writeText(text).then(() => {
    const orig = btn.textContent;
    btn.textContent = '已复制';
    btn.classList.add('copied');
    setTimeout(() => { btn.textContent = orig; btn.classList.remove('copied'); }, 1500);
  });
}

// 代码块复制（从 HTML 内联调用）
window.copyCode = function(btn, code) {
  const text = code.replace(/&#96;/g, '`');
  navigator.clipboard.writeText(text).then(() => {
    btn.textContent = '已复制';
    btn.classList.add('copied');
    setTimeout(() => { btn.textContent = '复制'; btn.classList.remove('copied'); }, 1500);
  });
};

// ── 导出对话 ─────────────────────────────────────────────

async function exportConversation() {
  if (!state.currentConvId) return;
  const data = await api('GET', `/conversations/${state.currentConvId}`);
  const lines = [`# ${data.title}\n风格：${data.style.name}\n`];
  data.messages.forEach(m => {
    lines.push(`**${m.role === 'user' ? '我' : 'AI'}**\n${m.content}\n`);
  });
  const blob = new Blob([lines.join('\n---\n\n')], { type: 'text/markdown' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${data.title}.md`;
  a.click();
}

// ── 主题切换 ─────────────────────────────────────────────

function toggleTheme() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  document.documentElement.dataset.theme = isDark ? 'light' : 'dark';
  dom.themeBtn.textContent = isDark ? '○' : '●';
  syncHljsTheme();
}

function syncHljsTheme() {
  const isDark = document.documentElement.dataset.theme === 'dark';
  document.getElementById('hljs-light').disabled = isDark;
  document.getElementById('hljs-dark').disabled  = !isDark;
}

// ── 工具 ─────────────────────────────────────────────────

// ── 自动生成对话标题 ─────────────────────────────────────────

async function autoGenerateTitle() {
  if (!state.currentConvId) return;
  // 只在标题还是「新对话」时触发一次，防止每次回复都覆盖
  if (dom.headerTitle.textContent.trim() !== '新对话') return;
  try {
    const data = await api('POST', `/conversations/${state.currentConvId}/generate-title`);
    if (data?.title) {
      dom.headerTitle.textContent = data.title;  // 同步更新对话头
    }
  } catch (_) {
    // 标题生成失败不影响主流程，静默忽略
  }
}

// ── 工具 ─────────────────────────────────────────────────

function escHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
