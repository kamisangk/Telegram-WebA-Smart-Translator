// ==UserScript==
// @name         Telegram Web - 批量翻译工具 (Smart Translator)
// @namespace    https://github.com/kamisangk/Telegram-WebA-Smart-Translator
// @version      0.1.0
// @description  为 Telegram Web提供的批量翻译脚本。
// @match        https://web.telegram.org/a/*
// @require      https://cdn.jsdelivr.net/npm/idb@7/build/umd.js
// @grant        GM_xmlhttpRequest
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_registerMenuCommand
// @connect      *
// ==/UserScript==

(async function () {
    'use strict';

    const scriptStartTime = Date.now();
    let isAppInit = true;
    setTimeout(() => isAppInit = false, 5000); 

    // ==========================================
    // 1. 基础辅助工具
    // ==========================================
    function getCurrentChatInfo() {
        const match = window.location.hash.match(/#([-\d_]+)/);
        if (!match) return { id: null, name: 'Unknown' };
        const id = match[1];
        let name = 'Chat ' + id;
        const titleEl = document.querySelector('.ChatInfo .title, .chat-title, .ChatHeader .title');
        if (titleEl) name = titleEl.innerText.trim();
        return { id, name };
    }

    function getAvatarColor(id) {
        const colors = ['#f56565', '#ed8936', '#ecc94b', '#48bb78', '#38b2ac', '#4299e1', '#667eea', '#9f7aea', '#ed64a6'];
        const num = Math.abs(parseInt(id.replace(/\D/g, '') || '0'));
        return colors[num % colors.length];
    }

    // 提取纯净文本，剔除时间戳与多余节点
    function extractCleanText(element) {
        if (!element) return '';
        const clone = element.cloneNode(true);
        clone.querySelectorAll('.time, .MessageMeta, .message-time, .tt-inline-btn, .custom-translation, .tt-translated-mark').forEach(el => el.remove());
        let text = clone.innerText.trim();
        text = text.replace(/[\s\n\u00A0\u200B]*\d{1,2}:\d{2}(?::\d{2})?[\s\n\u00A0\u200B]*(AM|PM|am|pm)?[\s\n\u00A0\u200B]*$/i, '').trim();
        return text;
    }

    function isOwnMessage(node) {
        return node.classList.contains('own') || node.classList.contains('message-out');
    }

    function getPureText(text) { 
        return text.replace(/(https?:\/\/[^\s]+)|(@\w+)|(\/\w+)|(\b\d{1,2}:\d{2}(?::\d{2})?\s*(AM|PM|am|pm)?\b)/g, '')
                   .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}...]/gu, '')
                   .trim(); 
    }

    function escapeHTML(str) {
        if (!str) return '';
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function extractJSONFromText(text) {
        const match = text.match(/\[[\s\S]*\]/);
        return match ? match[0] : text;
    }

    function formatError(err) {
        if (!err) return 'Unknown Error';
        if (err.status) return `HTTP ${err.status} ${err.statusText || ''}`;
        if (err.message) return err.message;
        try { return JSON.stringify(err); } catch (e) { return String(err); }
    }

    // ==========================================
    // 2. 多语言与数据持久化
    // ==========================================
    const i18n = {
        zh: {
            tabBasic: '基础设置', tabDetect: '语言检测', tabStats: '统计/缓存', tabLogs: '请求日志',
            uiLang: '界面语言', apiEndpoint: 'API 接口', apiKey: 'API 密钥',
            modelName: '模型名称', fetchModels: '获取列表', targetLang: '目标语言',
            batchDelay: '请求合并延迟 (秒)', useDebounce: '防抖',
            targetChats: '已授权生效的会话', addCurrentChat: '添加当前会话',
            addManualChat: '手动添加', manualIdPlaceholder: '输入群组/私聊 ID',
            autoTranslateChat: '自动翻译新消息',
            detectMode: '判定方式', detectLocal: '本地正则 (极速)', detectApi: '模型判定 (精准)',
            skipLangs: '跳过指定文字 (不翻译该文字)', 
            langZh: '中文', langEn: '英语', langJa: '日语', langDe: '德语', 
            langRu: '俄语', langFr: '法语', langEs: '西班牙语', langLa: '拉丁语',
            apiDetectNotice: '留空使用基础设置。', dEndpoint: '判定接口', dApiKey: '判定密钥', dModel: '判定模型',
            statCalls: '总请求', statSuccess: '成功', statTokens: 'Tokens',
            cacheTotal: '缓存总计', clearAllCache: '清空所有缓存', clearStats: '重置统计', clearLogs: '清空日志', copyLogs: '复制日志',
            detailedLogs: '记录详细日志 (请求/响应)', expandDetails: '▶ 展开', collapseDetails: '▼ 收起',
            save: '保存并生效', close: '关闭', toastSaved: '配置已保存，实时生效', toastNoKey: '请填写 API 密钥',
            toastFetchOk: '拉取成功', toastNoChat: '未获取到当前聊天', 
            btnSettings: '⚙️ 设置', btnTranslateOnly: '⚙️ 翻译', btnBatch: '🔄 翻译本页', 
            batchTranslating: '已合并请求并发送...', emptyListMsg: '列表为空，请添加会话。', emptyLogsMsg: '暂无日志',
            translatedMark: '[译]', waitingBatchMark: '⏳ 等待中...', translatingMark: '⏳ 翻译中...', btnInline: '[译]',
            typeTrans: '翻译', typeDetect: '判定',
            srcManual: '单条', srcPage: '本页', srcAuto: '监听', srcInit: '进群',
            copySuccess: '日志已复制到剪贴板', copyFail: '复制失败，请手动选择',
            transFailed: '❌ 翻译失败', clickRetry: '点击重试'
        },
        'zh-TW': {
            tabBasic: '基礎設定', tabDetect: '語言偵測', tabStats: '統計/快取', tabLogs: '請求日誌',
            uiLang: '介面語言', apiEndpoint: 'API 介面', apiKey: 'API 金鑰',
            modelName: '模型名稱', fetchModels: '取得列表', targetLang: '目標語言',
            batchDelay: '請求合併延遲 (秒)', useDebounce: '防抖',
            targetChats: '已授權生效的會話', addCurrentChat: '新增目前會話',
            addManualChat: '手動新增', manualIdPlaceholder: '輸入 ID',
            autoTranslateChat: '自動翻譯新訊息',
            detectMode: '判定方式', detectLocal: '本地正則 (極速)', detectApi: '模型判定 (精準)',
            skipLangs: '跳過指定文字 (不翻譯該文字)', 
            langZh: '中文', langEn: '英語', langJa: '日語', langDe: '德語', 
            langRu: '俄語', langFr: '法語', langEs: '西班牙語', langLa: '拉丁語',
            apiDetectNotice: '留空使用基礎設定。', dEndpoint: '判定介面', dApiKey: '判定金鑰', dModel: '判定模型',
            statCalls: '總請求', statSuccess: '成功', statTokens: 'Tokens',
            cacheTotal: '快取總計', clearAllCache: '清空所有快取', clearStats: '重置統計', clearLogs: '清空日誌', copyLogs: '複製日誌',
            detailedLogs: '記錄詳細日誌 (請求/響應)', expandDetails: '▶ 展開', collapseDetails: '▼ 收起',
            save: '儲存並生效', close: '關閉', toastSaved: '配置已儲存', toastNoKey: '請填寫 API 金鑰',
            toastFetchOk: '取得成功', toastNoChat: '未取得目前聊天', 
            btnSettings: '⚙️ 設定', btnTranslateOnly: '⚙️ 翻譯', btnBatch: '🔄 翻譯本頁', 
            batchTranslating: '已合併請求並發送...', emptyListMsg: '列表為空，請新增會話。', emptyLogsMsg: '暫無日誌',
            translatedMark: '[譯]', waitingBatchMark: '⏳ 等待中...', translatingMark: '⏳ 翻譯中...', btnInline: '[譯]',
            typeTrans: '翻譯', typeDetect: '判定',
            srcManual: '單條', srcPage: '本頁', srcAuto: '監聽', srcInit: '進群',
            copySuccess: '日誌已複製到剪貼簿', copyFail: '複製失敗，請手動選擇',
            transFailed: '❌ 翻譯失敗', clickRetry: '點擊重試'
        },
        en: {
            tabBasic: 'Basic', tabDetect: 'Detect', tabStats: 'Stats', tabLogs: 'Logs',
            uiLang: 'UI Language', apiEndpoint: 'API Endpoint', apiKey: 'API Key',
            modelName: 'Model', fetchModels: 'Fetch', targetLang: 'Target',
            batchDelay: 'Batch Delay (s)', useDebounce: 'Debounce',
            targetChats: 'Authorized Chats', addCurrentChat: 'Add Current',
            addManualChat: 'Add ID', manualIdPlaceholder: 'Enter ID',
            autoTranslateChat: 'Auto-translate',
            detectMode: 'Detection', detectLocal: 'Regex', detectApi: 'Model API',
            skipLangs: 'Skip Text', 
            langZh: 'Chinese', langEn: 'English', langJa: 'Japanese', langDe: 'German', 
            langRu: 'Russian', langFr: 'French', langEs: 'Spanish', langLa: 'Latin',
            apiDetectNotice: 'Leave empty for default.', dEndpoint: 'Detect API', dApiKey: 'Detect Key', dModel: 'Detect Model',
            statCalls: 'Reqs', statSuccess: 'Success', statTokens: 'Tokens',
            cacheTotal: 'Total Cache', clearAllCache: 'Clear All', clearStats: 'Reset', clearLogs: 'Clear Logs', copyLogs: 'Copy Logs',
            detailedLogs: 'Save Detailed Logs (Req/Res)', expandDetails: '▶ Expand', collapseDetails: '▼ Collapse',
            save: 'Save', close: 'Close', toastSaved: 'Saved!', toastNoKey: 'API Key missing',
            toastFetchOk: 'Fetched', toastNoChat: 'No chat found', 
            btnSettings: '⚙️ Settings', btnTranslateOnly: '⚙️ Translate', btnBatch: '🔄 Trans Page',
            batchTranslating: 'Batch request sent...', emptyListMsg: 'List empty.', emptyLogsMsg: 'No logs',
            translatedMark: '[TR]', waitingBatchMark: '⏳ Waiting...', translatingMark: '⏳ Translating...', btnInline: '[TR]',
            typeTrans: 'Trans', typeDetect: 'Detect',
            srcManual: 'Manual', srcPage: 'Page', srcAuto: 'Listen', srcInit: 'Init',
            copySuccess: 'Logs copied', copyFail: 'Failed to copy',
            transFailed: '❌ Failed', clickRetry: 'Click to retry'
        }
    };

    let uiLang = 'auto'; let t = {};
    function updateI18n() {
        uiLang = GM_getValue('tg_translator_uiLang', 'auto');
        let eff = uiLang;
        if (eff === 'auto') { 
            const nav = navigator.language.toLowerCase();
            eff = (nav.includes('tw')||nav.includes('hk')||nav.includes('hant')) ? 'zh-TW' : (nav.includes('zh') ? 'zh' : 'en');
        }
        t = i18n[eff] || i18n['en'];
    }
    updateI18n(); 

    function showToast(msg, type = 'info') {
        let toast = document.getElementById('tt-toast');
        if (!toast) { toast = document.createElement('div'); toast.id = 'tt-toast'; document.body.appendChild(toast); }
        toast.innerText = msg;
        toast.style.background = type === 'error' ? '#ef4444' : (type === 'success' ? '#10b981' : 'rgba(0,0,0,0.8)');
        toast.style.opacity = '1'; toast.style.transform = 'translate(-50%, 0)';
        setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translate(-50%, -20px)'; }, 2500);
    }

    const db = await idb.openDB('TGTranslatorDB', 4, {
        upgrade(db, oldV, newV, trans) {
            if (oldV < 1) db.createObjectStore('translations');
            if (oldV < 2) { db.createObjectStore('stats'); trans.objectStore('stats').put({ calls: 0, success: 0, tokens: 0 }, 'usage'); }
            if (oldV < 3) trans.objectStore('translations').clear();
            if (oldV < 4) db.createObjectStore('logs', { keyPath: 'id', autoIncrement: true });
        },
    });

    async function updateStats(isSuccess, tokens) {
        let usage = await db.get('stats', 'usage') || { calls: 0, success: 0, tokens: 0 };
        usage.calls += 1; if (isSuccess) usage.success += 1; if (tokens) usage.tokens += tokens;
        await db.put('stats', usage, 'usage');
    }

    async function addLog(type, status, model, tokens, details, req = null, res = null) {
        const log = { type, status, model, tokens, time: Date.now(), details, req, res };
        await db.add('logs', log);
        const count = await db.count('logs');
        if (count > 200) {
            const keys = await db.getAllKeys('logs');
            for (const k of keys.slice(0, count - 200)) await db.delete('logs', k);
        }
    }

    let oldSettings = GM_getValue('tg_translator_settings', {});
    if (oldSettings.skipLangs) {
        oldSettings.skipLangs = oldSettings.skipLangs.map(l => (l === 'zh-CN' || l === 'zh-TW') ? 'zh' : l);
        oldSettings.skipLangs = [...new Set(oldSettings.skipLangs)];
    }

    let settings = Object.assign({
        endpoint: 'https://api.openai.com/v1/chat/completions', apiKey: '', model: 'gpt-4o-mini', targetLang: '简体中文',
        batchDelay: 2, useDebounce: true, detailedLogs: false, targetChats: [], detectMode: 'local', skipLangs: ['zh'],
        detectEndpoint: '', detectApiKey: '', detectModel: ''
    }, oldSettings);

    // ==========================================
    // 3. 语言判定引擎
    // ==========================================
    const langFamilies = {
        latin: ['en', 'fr', 'de', 'es', 'la'],
        chinese: ['zh'],
        japanese: ['ja'],
        russian: ['ru']
    };

    function isNativeLanguage(text) {
        if (!settings.skipLangs || settings.skipLangs.length === 0) return false;
        const pure = getPureText(text); if (pure.length === 0) return true; 

        const latinRatio = (pure.match(/[a-zA-Z\u00C0-\u024F]/g) || []).length / pure.length;
        const cyrillicRatio = (pure.match(/[\u0400-\u04FF]/g) || []).length / pure.length;
        const cjkRatio = (pure.match(/[\u4E00-\u9FFF]/g) || []).length / pure.length;
        const kanaRatio = (pure.match(/[\u3040-\u30FF]/g) || []).length / pure.length;

        if (cjkRatio > 0.4 && kanaRatio === 0) {
            if (settings.skipLangs.includes('zh')) return true;
        }
        if (kanaRatio > 0.05 || (cjkRatio > 0.4 && kanaRatio > 0)) {
            if (settings.skipLangs.includes('ja')) return true;
        }
        if (cyrillicRatio > 0.4) {
            if (settings.skipLangs.includes('ru')) return true;
        }
        if (latinRatio > 0.7) {
            const selectedLatinLangs = langFamilies.latin.filter(l => settings.skipLangs.includes(l));
            if (selectedLatinLangs.length === langFamilies.latin.length) {
                return true;
            } else if (selectedLatinLangs.length > 0) {
                return false;
            }
        }
        return false;
    }

    async function batchDetectAPI(items) {
        const ep = settings.detectEndpoint || settings.endpoint; 
        const ak = settings.detectApiKey || settings.apiKey; 
        const mo = settings.detectModel || settings.model;
        if (!ak) return items.map(it => ({...it, needed: true}));

        const skipMap = { 
            'zh': 'Chinese', 'en': 'English', 'ja': 'Japanese', 
            'de': 'German', 'ru': 'Russian', 'fr': 'French', 
            'es': 'Spanish', 'la': 'Latin' 
        };
        const skipNames = settings.skipLangs.map(l => skipMap[l]).filter(Boolean).join(', ');
        
        const payload = items.map(it => ({ id: it.id, text: getPureText(it.text) }));
        const prompt = `Determine if each text in this JSON array needs translation to ${settings.targetLang}. 
        Skip (return NO) if the text is primarily in: [${skipNames}]. 
        Return ONLY a JSON array with same IDs and a "needed" boolean (true/false).
        No markdown.\n\n` + JSON.stringify(payload);
        
        const reqStr = JSON.stringify({ model: mo, messages: [{ role: "user", content: prompt }], temperature: 0.1 });
        const srcStr = [...new Set(items.map(b => b.source))].map(s => t['src' + s] || s).join('/');
        const logType = `[${srcStr}] ${t.typeDetect}`;

        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'POST', url: ep, headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ak}` },
                data: reqStr,
                onload: (res) => {
                    try {
                        const resJson = JSON.parse(res.responseText);
                        if (resJson.error || !resJson.choices || !resJson.choices[0]) throw new Error(resJson.error?.message || 'API Empty Response');
                        
                        let rawContent = resJson.choices[0].message.content;
                        let jsonContent = extractJSONFromText(rawContent);
                        const results = JSON.parse(jsonContent);
                        addLog(logType, 'Success', mo, resJson.usage?.total_tokens || 0, `Checked ${items.length} msgs`, settings.detailedLogs ? reqStr : null, settings.detailedLogs ? res.responseText : null);
                        
                        resolve(items.map(it => {
                            const found = results.find(r => r.id === it.id);
                            return {...it, needed: found ? found.needed : true};
                        }));
                    } catch (e) {
                        addLog(logType, 'Error (Downgrade to Local)', mo, 0, e.message, settings.detailedLogs ? reqStr : null, settings.detailedLogs ? res.responseText : null);
                        resolve(items.map(it => ({...it, needed: true})));
                    }
                },
                onerror: (err) => {
                    addLog(logType, 'Error (Downgrade to Local)', mo, 0, formatError(err), settings.detailedLogs ? reqStr : null, settings.detailedLogs ? formatError(err) : null);
                    resolve(items.map(it => ({...it, needed: true})));
                }
            });
        });
    }

    // ==========================================
    // 4. 异步调度中心 (检测队列与翻译队列)
    // ==========================================
    
    let detectQueue = [];
    let detectTimer = null;
    const pendingDetectIds = new Set(); 

    function renderState(msgId, state) {
        const el = document.querySelector(`[data-message-id="${msgId}"] .text-content`);
        if (!el) return;
        let transDiv = el.querySelector('.custom-translation');
        if (!transDiv) { transDiv = document.createElement('div'); el.appendChild(transDiv); }
        transDiv.className = 'custom-translation loading';
        transDiv.innerText = (state === 'waiting') ? t.waitingBatchMark : t.translatingMark;
        const btn = el.querySelector('.tt-inline-btn'); if (btn) btn.style.display = 'none';
    }

    function renderResult(msgId, text) {
        const el = document.querySelector(`[data-message-id="${msgId}"] .text-content`);
        if (!el || !text) return;
        let transDiv = el.querySelector('.custom-translation');
        if (!transDiv) { transDiv = document.createElement('div'); el.appendChild(transDiv); }
        
        transDiv.className = 'custom-translation'; 
        transDiv.innerText = text + " ";
        transDiv.style.cursor = 'default';
        transDiv.style.color = 'inherit';
        transDiv.onclick = null;

        const mark = document.createElement('span'); mark.className = 'tt-translated-mark'; mark.innerText = t.translatedMark;
        transDiv.appendChild(mark);
        
        const btn = el.querySelector('.tt-inline-btn'); if (btn) btn.remove();
        el.setAttribute('data-tt-detected', 'true');
    }

    function pushToDetectQueue(msgId, text, chatInfo, isAuto, source) {
        if (!detectQueue.find(it => it.id === msgId) && !pendingDetectIds.has(msgId)) {
            detectQueue.push({ id: msgId, text, chatInfo, isAuto, source });
            pendingDetectIds.add(msgId);
        }
        if (detectTimer) clearTimeout(detectTimer); 
        detectTimer = setTimeout(processDetectQueue, 800); 
    }

    async function processDetectQueue() {
        detectTimer = null;
        if (detectQueue.length === 0) return;
        const batch = [...detectQueue]; detectQueue = [];

        let toApiDetect = [];
        let toLocalDetect = [];

        batch.forEach(item => {
            const pure = getPureText(item.text);
            if (pure.length === 0) {
                handleDetectResult(item, false); return;
            }
            if (isNativeLanguage(item.text)) {
                handleDetectResult(item, false); return;
            }
            if (settings.detectMode === 'api' && (settings.detectApiKey || settings.apiKey)) {
                toApiDetect.push(item);
            } else {
                toLocalDetect.push(item);
            }
        });

        if (toApiDetect.length > 0) {
            try {
                const apiResults = await batchDetectAPI(toApiDetect);
                toApiDetect.forEach(item => {
                    const found = apiResults.find(r => String(r.id) === String(item.id));
                    handleDetectResult(item, found ? found.needed : true);
                });
            } catch (e) {
                toApiDetect.forEach(item => {
                    const needed = !isNativeLanguage(item.text);
                    handleDetectResult(item, needed);
                });
            }
        }

        toLocalDetect.forEach(item => {
            const needed = !isNativeLanguage(item.text);
            handleDetectResult(item, needed);
        });
    }

    function handleDetectResult(item, needed) {
        pendingDetectIds.delete(item.id); 
        const el = document.querySelector(`[data-message-id="${item.id}"] .text-content`);
        if (!el) return;

        el.setAttribute('data-tt-detected', 'true');

        if (!needed || el.querySelector('.custom-translation')) return;

        if (item.isAuto || item.source === 'Page') {
            pushToTranslationQueue(item.id, item.text, item.chatInfo, false, false, item.source);
        } else {
            if (!el.querySelector('.tt-inline-btn')) {
                const btn = document.createElement('span'); 
                btn.className = 'tt-inline-btn'; 
                btn.innerText = t.btnInline;
                btn.onclick = (e) => { 
                    e.stopPropagation(); 
                    pushToTranslationQueue(item.id, item.text, item.chatInfo, true, true, 'Manual'); 
                };
                el.appendChild(btn);
            }
        }
    }

    let translationQueue = []; 
    let transTimer = null;
    let isProcessingTrans = false;

    function pushToTranslationQueue(msgId, text, chatInfo, immediate, force, source) {
        if (!translationQueue.find(it => it.id === msgId)) {
            translationQueue.push({ id: msgId, text, chatId: chatInfo.id, chatName: chatInfo.name, force, source });
            renderState(msgId, 'waiting');
        }
        if (immediate) {
            if (transTimer) clearTimeout(transTimer);
            processTranslationQueue(); 
        } else {
            const delayMs = (settings.batchDelay !== undefined ? settings.batchDelay : 2) * 1000;
            if (delayMs <= 0) {
                if (transTimer) clearTimeout(transTimer);
                processTranslationQueue();
            } else {
                if (settings.useDebounce || !transTimer) {
                    if (transTimer) clearTimeout(transTimer);
                    transTimer = setTimeout(processTranslationQueue, delayMs);
                }
            }
        }
    }

    async function processTranslationQueue() {
        if (isProcessingTrans) return; 
        if (transTimer) clearTimeout(transTimer); transTimer = null;
        if (translationQueue.length === 0 || !settings.apiKey) return;
        
        isProcessingTrans = true;
        const batch = [...translationQueue]; translationQueue = [];
        
        batch.forEach(it => renderState(it.id, 'translating'));
        
        const chatInfo = getCurrentChatInfo();
        const payload = batch.map(it => ({ id: it.id, text: it.text }));
        const prompt = `Translate to ${settings.targetLang}. Return strictly a JSON array (keep 'id', modify 'text'). No markdown.\n\n` + JSON.stringify(payload);
        const reqStr = JSON.stringify({ model: settings.model, messages: [{ role: "user", content: prompt }], temperature: 0.3 });

        const srcStr = [...new Set(batch.map(b => b.source))].map(s => t['src' + s] || s).join('/');
        const logType = `[${srcStr}] ${t.typeTrans}`;

        GM_xmlhttpRequest({
            method: 'POST', url: settings.endpoint, headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${settings.apiKey}` },
            data: reqStr,
            onload: async function(res) {
                try {
                    const resJson = JSON.parse(res.responseText); 
                    if (resJson.error || !resJson.choices || !resJson.choices[0]) throw new Error(resJson.error?.message || 'API Error');
                    
                    let rawContent = resJson.choices[0].message.content;
                    let jsonContent = extractJSONFromText(rawContent);
                    const translatedItems = JSON.parse(jsonContent);
                    
                    const tokens = resJson.usage?.total_tokens || 0;
                    updateStats(true, tokens);
                    addLog(logType, 'Success', settings.model, tokens, `Batch: ${batch.length}`, settings.detailedLogs ? reqStr : null, settings.detailedLogs ? res.responseText : null);
                    
                    const dbTasks = translatedItems.map(async item => {
                        const original = batch.find(r => String(r.id) === String(item.id));
                        if (original) {
                            await db.put('translations', { text: item.text, chatId: original.chatId, chatName: original.chatName, msgId: item.id }, `${original.chatId}_${item.id}`);
                            if (getCurrentChatInfo().id === original.chatId) renderResult(item.id, item.text);
                        }
                    });
                    await Promise.all(dbTasks);
                } catch (e) {
                    addLog(logType, 'Error', settings.model, 0, e.message, settings.detailedLogs ? reqStr : null, settings.detailedLogs ? res.responseText : null);
                    batch.forEach(it => { 
                        const el = document.querySelector(`[data-message-id="${it.id}"] .custom-translation`); 
                        if(el) {
                            el.innerText = `${t.transFailed} (${t.clickRetry})`;
                            el.style.cursor = 'pointer'; el.style.color = '#ef4444';
                            el.onclick = (ev) => {
                                ev.stopPropagation(); el.remove(); 
                                pushToTranslationQueue(it.id, it.text, getCurrentChatInfo(), true, true, 'Manual');
                            };
                        } 
                    });
                } finally {
                    isProcessingTrans = false;
                    if (translationQueue.length > 0) processTranslationQueue();
                }
            },
            onerror: (err) => {
                addLog(logType, 'Error', settings.model, 0, formatError(err), settings.detailedLogs ? reqStr : null, settings.detailedLogs ? formatError(err) : null);
                isProcessingTrans = false;
                if (translationQueue.length > 0) processTranslationQueue();
            }
        });
    }

    // ==========================================
    // 5. 设置面板与交互
    // ==========================================
    async function createSettingsUI(defaultTab = 'basic') {
        if (document.getElementById('tg-trans-settings')) document.getElementById('tg-trans-settings').remove();
        let usage = await db.get('stats', 'usage') || { calls: 0, success: 0, tokens: 0 };
        const allCache = await db.getAll('translations');
        let cacheGroups = {};
        allCache.forEach(item => {
            if (item && item.chatId) {
                if (!cacheGroups[item.chatId]) cacheGroups[item.chatId] = { name: item.chatName || 'Unknown', count: 0, id: item.chatId };
                cacheGroups[item.chatId].count++;
            }
        });

        const renderChatListHTML = () => {
            if (settings.targetChats.length === 0) return `<div style="text-align:center; color:#999; font-size:12px; padding:15px; border:1px dashed #ccc; border-radius:8px;">${t.emptyListMsg}</div>`;
            return settings.targetChats.map((chat, index) => {
                const initial = (chat.name || 'U').charAt(0).toUpperCase();
                const bgColor = getAvatarColor(chat.id);
                return `
                    <div class="tt-target-chat-item">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <div class="tt-chat-avatar" style="background:${bgColor};">${initial}</div>
                            <div><div class="tt-chat-name">${chat.name}</div><div class="tt-chat-id">ID: ${chat.id}</div></div>
                        </div>
                        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:6px;">
                            <label class="tt-checkbox-label" style="font-size:11px; margin:0; color:#555;">
                                <input type="checkbox" class="tt-auto-cb" data-index="${index}" ${chat.auto ? 'checked' : ''}> ${t.autoTranslateChat}
                            </label>
                            <button class="tt-small-btn tt-remove-chat" data-index="${index}" style="color:#ef4444; background:rgba(239,68,68,0.1); padding:2px 8px;">移除</button>
                        </div>
                    </div>
                `;
            }).join('');
        };

        const html = `
            <div id="tg-trans-settings" class="tg-trans-modal">
                <div class="tg-trans-content">
                    <div class="tg-tabs">
                        <div class="tg-tab ${defaultTab === 'basic' ? 'active' : ''}" data-tab="basic">${t.tabBasic}</div>
                        <div class="tg-tab ${defaultTab === 'detect' ? 'active' : ''}" data-tab="detect">${t.tabDetect}</div>
                        <div class="tg-tab ${defaultTab === 'stats' ? 'active' : ''}" data-tab="stats">${t.tabStats}</div>
                        <div class="tg-tab ${defaultTab === 'logs' ? 'active' : ''}" data-tab="logs">${t.tabLogs}</div>
                    </div>
                    
                    <div id="tg-tab-basic" class="tg-tab-pane" style="display:${defaultTab === 'basic' ? 'block' : 'none'};">
                        <div style="display:flex; gap:10px;">
                            <div style="flex:1;"><label>${t.uiLang}</label><select id="tt-uilang-select" class="tt-input"><option value="auto" ${GM_getValue('tg_translator_uiLang') === 'auto' ? 'selected' : ''}>跟随系统 (Auto)</option><option value="zh" ${GM_getValue('tg_translator_uiLang') === 'zh' ? 'selected' : ''}>简体中文</option><option value="zh-TW" ${GM_getValue('tg_translator_uiLang') === 'zh-TW' ? 'selected' : ''}>繁體中文</option><option value="en" ${GM_getValue('tg_translator_uiLang') === 'en' ? 'selected' : ''}>English</option></select></div>
                            <div style="flex:1;"><label>${t.targetLang}</label><input type="text" id="tt-targetlang" class="tt-input" value="${settings.targetLang}"></div>
                        </div>
                        <label>${t.apiEndpoint}</label><input type="text" id="tt-endpoint" class="tt-input" value="${settings.endpoint}">
                        <label>${t.apiKey}</label><input type="password" id="tt-apikey" class="tt-input" value="${settings.apiKey}">
                        
                        <div style="display:flex; gap:10px; align-items:flex-end; margin-bottom:14px;">
                            <div style="flex:2;">
                                <label style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;"><span>${t.modelName}</span><button id="tt-fetch-models" class="tt-small-btn">${t.fetchModels}</button></label>
                                <div class="tt-dropdown-wrapper" style="margin-bottom:0;"><input type="text" id="tt-model" class="tt-input" value="${settings.model}" autocomplete="off" style="margin-bottom:0;"><div id="tt-model-list" class="tt-dropdown-list"></div></div>
                            </div>
                            <div style="flex:1;">
                                <label style="margin-bottom:6px; display:block;">${t.batchDelay}</label>
                                <div style="display:flex; align-items:center; gap:8px;">
                                    <input type="number" id="tt-batch-delay" class="tt-input" min="0" value="${settings.batchDelay}" style="margin-bottom:0; flex:1;">
                                    <label style="margin:0; font-size:12px; display:flex; align-items:center; gap:4px; color:#555; white-space:nowrap; height:36px;">
                                        <input type="checkbox" id="tt-use-debounce" ${settings.useDebounce ? 'checked' : ''}> ${t.useDebounce}
                                    </label>
                                </div>
                            </div>
                        </div>

                        <div style="margin-top:8px; border-top:1px solid #eee; padding-top:12px;"><label style="color:#3390ec; font-weight:bold; margin-bottom:10px;">${t.targetChats}</label><div style="display:flex; gap:8px; margin-bottom:10px;"><input type="text" id="tt-manual-id" class="tt-input" style="margin-bottom:0; flex:1;" placeholder="${t.manualIdPlaceholder}"><button id="tt-add-manual" class="tt-small-btn" style="background:#10b981; color:#fff; padding:0 12px;">${t.addManualChat}</button><button id="tt-add-current" class="tt-small-btn" style="background:#3390ec; color:#fff; padding:0 12px;">${t.addCurrentChat}</button></div><div id="tt-target-chats-container" style="max-height:180px; overflow-y:auto; border:1px solid #e5e7eb; border-radius:8px; padding:8px; background:#f9fafb;">${renderChatListHTML()}</div></div>
                    </div>

                    <div id="tg-tab-detect" class="tg-tab-pane" style="display:${defaultTab === 'detect' ? 'block' : 'none'};">
                        <label>${t.detectMode}</label><select id="tt-detect-mode" class="tt-input"><option value="local" ${settings.detectMode === 'local' ? 'selected' : ''}>${t.detectLocal}</option><option value="api" ${settings.detectMode === 'api' ? 'selected' : ''}>${t.detectApi}</option></select>
                        <div id="tt-detect-local-wrap" style="display:block;">
                            <label>${t.skipLangs}</label>
                            <div style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:16px; font-size:13px; color:#555;">
                                <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" class="tt-skip-cb" value="zh" ${settings.skipLangs.includes('zh') ? 'checked' : ''}> ${t.langZh}</label>
                                <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" class="tt-skip-cb" value="en" ${settings.skipLangs.includes('en') ? 'checked' : ''}> ${t.langEn}</label>
                                <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" class="tt-skip-cb" value="ja" ${settings.skipLangs.includes('ja') ? 'checked' : ''}> ${t.langJa}</label>
                                <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" class="tt-skip-cb" value="de" ${settings.skipLangs.includes('de') ? 'checked' : ''}> ${t.langDe}</label>
                                <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" class="tt-skip-cb" value="ru" ${settings.skipLangs.includes('ru') ? 'checked' : ''}> ${t.langRu}</label>
                                <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" class="tt-skip-cb" value="fr" ${settings.skipLangs.includes('fr') ? 'checked' : ''}> ${t.langFr}</label>
                                <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" class="tt-skip-cb" value="es" ${settings.skipLangs.includes('es') ? 'checked' : ''}> ${t.langEs}</label>
                                <label style="display:flex; align-items:center; gap:4px;"><input type="checkbox" class="tt-skip-cb" value="la" ${settings.skipLangs.includes('la') ? 'checked' : ''}> ${t.langLa}</label>
                            </div>
                        </div>
                        <div id="tt-detect-api-wrap" style="display:${settings.detectMode === 'api' ? 'block' : 'none'}; background:#f9f9f9; padding:12px; border-radius:8px;"><p style="font-size:12px; color:#eab308; margin-top:0;">${t.apiDetectNotice}</p><label>${t.dEndpoint}</label><input type="text" id="tt-d-endpoint" class="tt-input" value="${settings.detectEndpoint}"><label>${t.dApiKey}</label><input type="password" id="tt-d-apikey" class="tt-input" value="${settings.detectApiKey}"><label>${t.dModel}</label><input type="text" id="tt-d-model" class="tt-input" value="${settings.detectModel}"></div>
                    </div>

                    <div id="tg-tab-stats" class="tg-tab-pane" style="display:${defaultTab === 'stats' ? 'block' : 'none'};"><div style="display:flex; justify-content: space-around; margin: 10px 0 20px;"><div style="text-align:center;"><div class="tt-stat-num" style="color:#3390ec;">${usage.calls}</div><div class="tt-stat-desc">${t.statCalls}</div></div><div style="text-align:center;"><div class="tt-stat-num" style="color:#4caf50;">${usage.success}</div><div class="tt-stat-desc">${t.statSuccess}</div></div><div style="text-align:center;"><div class="tt-stat-num" style="color:#ff9800;">${usage.tokens}</div><div class="tt-stat-desc">${t.statTokens}</div></div></div><button id="tt-clear-stats" class="tt-secondary-btn" style="width: 100%; margin-bottom: 20px;">${t.clearStats}</button><div style="border-top: 1px solid #eee; padding-top: 15px;"><div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;"><strong style="color:#166534; font-size:15px;">${t.cacheTotal}: ${allCache.length} </strong><button id="tt-clear-all-cache" class="tt-small-btn" style="color:#ef4444; border:1px solid #ef4444; background:transparent;">${t.clearAllCache}</button></div><div class="tt-cache-list">${Object.values(cacheGroups).map(g => `<div class="tt-target-chat-item" style="padding:8px; margin-bottom:6px;"><div style="display:flex; align-items:center; gap:10px;"><div class="tt-chat-avatar" style="background:${getAvatarColor(g.id)}; width:28px; height:28px; font-size:14px;">${g.name.charAt(0).toUpperCase()}</div><div><div class="tt-chat-name" style="font-size:13px;">${g.name}</div><div class="tt-chat-id" style="font-size:11px;">ID: ${g.id} • <span style="color:#3390ec; font-weight:bold;">${g.count}</span></div></div></div><button class="tt-small-btn tt-clear-chat-cache" data-chatid="${g.id}" style="color:#ef4444; background:rgba(239,68,68,0.1); padding:2px 8px;">清理</button></div>`).join('')}</div></div></div>

                    <div id="tg-tab-logs" class="tg-tab-pane" style="display:${defaultTab === 'logs' ? 'block' : 'none'};">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                            <label style="display:flex; align-items:center; gap:6px; font-size:12px; color:#555; margin:0;">
                                <input type="checkbox" id="tt-detailed-logs" ${settings.detailedLogs ? 'checked' : ''}> ${t.detailedLogs}
                            </label>
                            <div>
                                <button id="tt-copy-logs" class="tt-small-btn" style="color:#3b82f6; border:1px solid #3b82f6; background:transparent; margin-right:6px;">${t.copyLogs}</button>
                                <button id="tt-clear-logs" class="tt-small-btn" style="color:#ef4444; border:1px solid #ef4444; background:transparent;">${t.clearLogs}</button>
                            </div>
                        </div>
                        <div class="tt-log-list" id="tt-log-list-container"></div>
                    </div>
                    
                    <div class="tg-trans-btns"><button id="tt-save" class="tt-primary-btn">${t.save}</button><button id="tt-close" class="tt-secondary-btn">${t.close}</button></div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', html);

        async function renderLogs() {
            const container = document.getElementById('tt-log-list-container');
            if(!container) return;
            const logs = await db.getAll('logs'); logs.reverse();
            if(logs.length === 0) {
                container.innerHTML = `<div style="text-align:center; color:#999; font-size:12px; padding:15px;">${t.emptyLogsMsg}</div>`;
                return;
            }
            container.innerHTML = logs.map(l => `
                <div class="tt-log-item">
                    <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px;">
                        <span style="color:${l.status.includes('Success')?'#10b981':'#ef4444'}; font-weight:bold;">${l.type} - ${l.status}</span>
                        <span style="color:#888;">${new Date(l.time).toLocaleTimeString()}</span>
                    </div>
                    <div style="font-size:11px; color:#555;">
                        <div>Model: <span style="color:#3390ec;">${l.model}</span></div>
                        <div>Tokens: <span style="color:#ff9800; font-weight:bold;">${l.tokens}</span> | ${l.details}</div>
                    </div>
                    ${(l.req || l.res) ? `
                        <div style="margin-top:4px;">
                            <span class="tt-log-expand-btn">${t.expandDetails}</span>
                        </div>
                        <div class="tt-log-details" style="display:none;">
                            ${l.req ? `<div style="color:#444;"><strong>Request:</strong><br>${escapeHTML(l.req)}</div>` : ''}
                            ${l.res ? `<div style="color:#b91c1c; margin-top:6px;"><strong>Response:</strong><br>${escapeHTML(l.res)}</div>` : ''}
                        </div>
                    ` : ''}
                </div>
            `).join('');
            
            container.querySelectorAll('.tt-log-expand-btn').forEach(btn => {
                btn.onclick = () => {
                    const detailsDiv = btn.parentElement.nextElementSibling;
                    const isHidden = detailsDiv.style.display === 'none';
                    detailsDiv.style.display = isHidden ? 'block' : 'none';
                    btn.innerText = isHidden ? t.collapseDetails : t.expandDetails;
                };
            });
        }
        if (defaultTab === 'logs') renderLogs();

        document.getElementById('tt-copy-logs').onclick = async () => {
            const logs = await db.getAll('logs');
            if (logs.length === 0) return showToast(t.emptyLogsMsg, 'error');
            try {
                await navigator.clipboard.writeText(JSON.stringify(logs.reverse(), null, 2));
                showToast(t.copySuccess, 'success');
            } catch (e) {
                showToast(t.copyFail, 'error');
            }
        };

        const bindListEvents = () => {
            document.querySelectorAll('.tt-remove-chat').forEach(btn => { btn.onclick = (e) => { settings.targetChats.splice(parseInt(e.target.getAttribute('data-index')), 1); document.getElementById('tt-target-chats-container').innerHTML = renderChatListHTML(); bindListEvents(); }; });
            document.querySelectorAll('.tt-auto-cb').forEach(cb => { cb.onchange = (e) => { settings.targetChats[parseInt(e.target.getAttribute('data-index'))].auto = e.target.checked; }; });
        };
        bindListEvents();

        document.getElementById('tt-add-current').onclick = () => { const info = getCurrentChatInfo(); if (info.id) { if (!settings.targetChats.find(c => c.id === info.id)) { settings.targetChats.push({ id: info.id, name: info.name, auto: false }); document.getElementById('tt-target-chats-container').innerHTML = renderChatListHTML(); bindListEvents(); } else showToast('Exist'); } else showToast(t.toastNoChat, 'error'); };
        document.getElementById('tt-add-manual').onclick = () => { let val = document.getElementById('tt-manual-id').value.trim(); if (!val) return showToast('ID Required', 'error'); val = val.replace(/[^-0-9]/g, ''); if (!settings.targetChats.find(c => c.id === val)) { let name = 'Chat ' + val; const cur = getCurrentChatInfo(); if(cur.id === val && cur.name !== 'Unknown') name = cur.name; settings.targetChats.push({ id: val, name, auto: false }); document.getElementById('tt-target-chats-container').innerHTML = renderChatListHTML(); bindListEvents(); document.getElementById('tt-manual-id').value = ''; } else { showToast('该 ID 已存在'); } };
        document.getElementById('tt-fetch-models').onclick = () => { const ep = document.getElementById('tt-endpoint').value; const ak = document.getElementById('tt-apikey').value; if(!ak) return showToast(t.toastNoKey, 'error'); GM_xmlhttpRequest({ method: 'GET', url: `${ep.replace(/\/chat\/completions\/?$/, '')}/models`, headers: { 'Authorization': `Bearer ${ak}` }, onload: (res) => { try { const d = JSON.parse(res.responseText); if(d.data) { const list = document.getElementById('tt-model-list'); list.innerHTML = ''; d.data.forEach(m => { const item = document.createElement('div'); item.className = 'tt-dropdown-item'; item.innerText = m.id; item.onclick = () => { document.getElementById('tt-model').value = m.id; list.style.display = 'none'; }; list.appendChild(item); }); list.style.display = 'block'; showToast(t.toastFetchOk, 'success'); } } catch(e){} } }); };
        const modelInput = document.getElementById('tt-model'); const modelList = document.getElementById('tt-model-list'); modelInput.onfocus = () => { if(modelList.children.length > 0) modelList.style.display = 'block'; }; document.addEventListener('click', (e) => { if(e.target !== modelInput && modelList && !modelList.contains(e.target)) modelList.style.display = 'none'; });
        
        document.querySelectorAll('.tg-tab').forEach(tab => { tab.onclick = (e) => { document.querySelectorAll('.tg-tab').forEach(t => t.classList.remove('active')); document.querySelectorAll('.tg-tab-pane').forEach(p => p.style.display = 'none'); e.target.classList.add('active'); const id = e.target.getAttribute('data-tab'); document.getElementById('tg-tab-' + id).style.display = 'block'; if (id === 'logs') renderLogs(); }; });
        document.getElementById('tt-detect-mode').onchange = (e) => { document.getElementById('tt-detect-api-wrap').style.display = e.target.value === 'api' ? 'block' : 'none'; };
        
        document.getElementById('tt-clear-stats').onclick = async () => { await db.put('stats', { calls: 0, success: 0, tokens: 0 }, 'usage'); createSettingsUI('stats'); };
        document.getElementById('tt-clear-all-cache').onclick = async () => { await db.clear('translations'); createSettingsUI('stats'); };
        document.getElementById('tt-clear-logs').onclick = async () => { await db.clear('logs'); createSettingsUI('logs'); };
        document.querySelectorAll('.tt-clear-chat-cache').forEach(btn => { btn.onclick = async (e) => { const cid = e.target.getAttribute('data-chatid'); const ks = await db.getAllKeys('translations'); for (let k of ks) { if (k.startsWith(cid + '_')) await db.delete('translations', k); } createSettingsUI('stats'); }; });

        document.getElementById('tt-save').onclick = () => {
            GM_setValue('tg_translator_uiLang', document.getElementById('tt-uilang-select').value);
            settings.endpoint = document.getElementById('tt-endpoint').value; settings.apiKey = document.getElementById('tt-apikey').value;
            settings.model = document.getElementById('tt-model').value; settings.targetLang = document.getElementById('tt-targetlang').value;
            settings.batchDelay = Math.max(0, parseInt(document.getElementById('tt-batch-delay').value) || 2);
            settings.useDebounce = document.getElementById('tt-use-debounce').checked;
            
            const skips = []; document.querySelectorAll('.tt-skip-cb:checked').forEach(cb => skips.push(cb.value)); settings.skipLangs = skips;
            
            settings.detectMode = document.getElementById('tt-detect-mode').value; settings.detectEndpoint = document.getElementById('tt-d-endpoint').value; settings.detectApiKey = document.getElementById('tt-d-apikey').value; settings.detectModel = document.getElementById('tt-d-model').value;
            settings.detailedLogs = document.getElementById('tt-detailed-logs').checked;
            GM_setValue('tg_translator_settings', settings); 
            updateI18n(); 
            
            showToast(t.toastSaved, 'success'); updateFloatButtonsVisibility(); 
            if (isTargetChat()) {
                if (detectTimer) clearTimeout(detectTimer);
                if (transTimer) clearTimeout(transTimer);
                document.querySelectorAll('.Message').forEach(async msgNode => {
                    if (isOwnMessage(msgNode)) return;
                    const msgId = msgNode.getAttribute('data-message-id'); const content = msgNode.querySelector('.text-content'); if (!msgId || !content) return;
                    const textEl = msgNode.querySelector('.translatable-message') || content;
                    let raw = extractCleanText(textEl); if (getPureText(raw) === '') return;
                    const cached = await db.get('translations', `${getCurrentChatInfo().id}_${msgId}`);
                    if (!cached && !content.querySelector('.tt-inline-btn') && !content.querySelector('.custom-translation')) {
                        pushToDetectQueue(msgId, raw, getCurrentChatInfo(), settings.targetChats.find(c => c.id === getCurrentChatInfo().id)?.auto, 'Auto');
                    }
                });
            } else cleanupDOM();
            document.getElementById('tg-trans-settings').remove(); 
        };
        document.getElementById('tt-close').onclick = () => document.getElementById('tg-trans-settings').remove();
    }

    // ==========================================
    // 6. 悬浮窗与事件监听
    // ==========================================
    function createFloatingButtons() {
        if (document.getElementById('tg-trans-float-bar')) return;
        const bar = document.createElement('div'); bar.id = 'tg-trans-float-bar'; bar.className = 'tt-float-bar';
        const handle = document.createElement('div'); handle.id = 'tt-drag-handle'; handle.className = 'tt-drag-handle'; handle.innerHTML = '⋮⋮';
        const btnBatch = document.createElement('div'); btnBatch.id = 'tt-btn-batch'; btnBatch.className = 'tt-bar-btn'; btnBatch.onclick = translateVisibleMessages;
        const btnSet = document.createElement('div'); btnSet.id = 'tt-btn-set'; btnSet.className = 'tt-bar-btn'; btnSet.onclick = () => createSettingsUI('basic');
        
        bar.appendChild(handle); bar.appendChild(btnBatch); bar.appendChild(btnSet); document.body.appendChild(bar);
        
        const pos = GM_getValue('tg_translator_pos', { right: 30, bottom: 30 });
        if (pos.left !== undefined) bar.style.left = pos.left + 'px'; else bar.style.right = pos.right + 'px';
        if (pos.top !== undefined) bar.style.top = pos.top + 'px'; else bar.style.bottom = pos.bottom + 'px';
        
        let isD = false, sX, sY, iX, iY;
        const s = (e) => { isD = true; const cX = e.clientX || e.touches?.[0].clientX; const cY = e.clientY || e.touches?.[0].clientY; sX = cX; sY = cY; const r = bar.getBoundingClientRect(); iX = r.left; iY = r.top; e.preventDefault(); };
        const d = (e) => { if (!isD) return; const cX = e.clientX || e.touches?.[0].clientX; const cY = e.clientY || e.touches?.[0].clientY; let nX = iX + (cX - sX); let nY = iY + (cY - sY); nX = Math.max(0, Math.min(nX, window.innerWidth - bar.offsetWidth)); nY = Math.max(0, Math.min(nY, window.innerHeight - bar.offsetHeight)); bar.style.right = 'auto'; bar.style.bottom = 'auto'; bar.style.left = nX + 'px'; bar.style.top = nY + 'px'; };
        const e = () => { if (isD) { isD = false; GM_setValue('tg_translator_pos', { left: bar.offsetLeft, top: bar.offsetTop }); } };
        
        handle.addEventListener('mousedown', s); handle.addEventListener('touchstart', s, { passive: false });
        document.addEventListener('mousemove', d); document.addEventListener('touchmove', d, { passive: false });
        document.addEventListener('mouseup', e); document.addEventListener('touchend', e);
        
        updateFloatButtonsVisibility();
    }

    function updateFloatButtonsVisibility() { 
        const batchBtn = document.getElementById('tt-btn-batch'); 
        const setBtn = document.getElementById('tt-btn-set');
        if (batchBtn && setBtn) {
            batchBtn.innerHTML = t.btnBatch;
            if (isTargetChat()) {
                batchBtn.style.display = 'block'; 
                setBtn.innerHTML = t.btnSettings; 
            } else {
                batchBtn.style.display = 'none'; 
                setBtn.innerHTML = t.btnTranslateOnly; 
            }
        }
    }
    
    function isTargetChat() { if (!settings.targetChats.length) return false; const match = window.location.hash.match(/#([-\d_]+)/); return match && settings.targetChats.some(c => c.id === match[1]); }
    function cleanupDOM() { document.querySelectorAll('.tt-inline-btn, .custom-translation').forEach(b => b.remove()); }

    async function translateVisibleMessages() {
        if (!isTargetChat()) return showToast('Unauthorized', 'error');
        const chatInfo = getCurrentChatInfo(); let count = 0;
        document.querySelectorAll('.Message').forEach(node => {
            if (isOwnMessage(node)) return;
            const msgId = node.getAttribute('data-message-id'); const content = node.querySelector('.text-content');
            if (!msgId || !content || content.querySelector('.custom-translation')) return;
            
            const btn = content.querySelector('.tt-inline-btn');
            const textEl = node.querySelector('.translatable-message') || content;
            let raw = extractCleanText(textEl);
            if (getPureText(raw) !== '') {
                if (btn) {
                    pushToTranslationQueue(msgId, raw, chatInfo, false, true, 'Page');
                } else {
                    pushToDetectQueue(msgId, raw, chatInfo, true, 'Page'); 
                }
                count++; 
            }
        });
        if (count > 0) { 
            showToast(t.batchTranslating, 'success'); 
            if (detectTimer) clearTimeout(detectTimer);
            await processDetectQueue();
            if (transTimer) clearTimeout(transTimer);
            await processTranslationQueue();
        }
    }

    async function scanAndRenderDOM() {
        if (!isTargetChat()) return;
        const chatInfo = getCurrentChatInfo();
        const auto = settings.targetChats.find(c => c.id === chatInfo.id)?.auto || false;
        
        const messages = Array.from(document.querySelectorAll('.Message'));
        let foundUnread = false;

        const checkTasks = messages.map(async (node) => {
            if (isOwnMessage(node)) return;
            const msgId = node.getAttribute('data-message-id'); 
            const content = node.querySelector('.text-content');
            if (!msgId || !content) return;
            
            const textEl = node.querySelector('.translatable-message') || content;
            let raw = extractCleanText(textEl); 
            if (getPureText(raw) === '') return;
            
            const cached = await db.get('translations', `${chatInfo.id}_${msgId}`);
            if (cached) { 
                if (!content.querySelector('.custom-translation')) renderResult(msgId, cached.text); 
            }
            else if (!content.querySelector('.tt-inline-btn') && !content.querySelector('.custom-translation')) {
                pushToDetectQueue(msgId, raw, chatInfo, auto, 'Init'); 
                foundUnread = true;
            }
        });

        await Promise.all(checkTasks);

        if (foundUnread && detectTimer) {
            clearTimeout(detectTimer);
            processDetectQueue();
        }
    }

    GM_addStyle(`
        #tt-toast { position: fixed; top: 40px; left: 50%; transform: translate(-50%, -20px); color: #fff; padding: 10px 24px; border-radius: 8px; z-index: 10000; font-size: 14px; opacity: 0; transition: all 0.3s; pointer-events: none; box-shadow: 0 4px 12px rgba(0,0,0,0.2); }
        .tt-float-bar { position: fixed; display: flex; align-items: center; background: #3390ec; color: #fff; border-radius: 20px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); z-index: 9998; overflow: hidden; user-select: none; }
        .tt-drag-handle { padding: 10px 8px 10px 12px; cursor: grab; opacity: 0.7; font-size: 14px; }
        .tt-bar-btn { padding: 10px 16px; cursor: pointer; font-size: 13px; font-weight: 500; text-align: center; flex: 1; border-left: 1px solid rgba(255,255,255,0.2); transition: background 0.2s; white-space: nowrap; }
        .tt-bar-btn:hover { background: rgba(0,0,0,0.1); }
        .tg-trans-modal { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.6); z-index: 9999; display: flex; justify-content: center; align-items: center; }
        .tg-trans-content { background: var(--surface-color, #ffffff); padding: 24px; border-radius: 12px; width: 440px; max-height: 85vh; overflow-y: auto; color: var(--text-color, #111); font-family: sans-serif; box-shadow: 0 10px 30px rgba(0,0,0,0.3); }
        .tg-tabs { display: flex; border-bottom: 2px solid #eee; margin-bottom: 16px; }
        .tg-tab { padding: 10px 16px; cursor: pointer; color: #777; font-weight: 500; font-size: 14px; }
        .tg-tab.active { color: #3390ec; border-bottom: 2px solid #3390ec; margin-bottom: -2px; }
        .tg-trans-content label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; color: var(--text-color, #555); }
        .tt-input { width: 100%; margin-bottom: 14px; padding: 10px; border: 1px solid rgba(128,128,128,0.3); border-radius: 8px; box-sizing: border-box; font-size: 14px; outline: none; }
        .tt-small-btn { background: rgba(51, 144, 236, 0.1); color: #3390ec; border: none; border-radius: 6px; padding: 4px 10px; font-size: 12px; cursor: pointer; font-weight:bold; }
        .tg-trans-btns { display: flex; justify-content: flex-end; gap: 12px; margin-top: 20px; }
        .tg-trans-btns button { padding: 10px 20px; border: none; border-radius: 8px; cursor: pointer; font-size: 14px; font-weight: 500; }
        .tt-primary-btn { background: #3390ec; color: #fff; }
        .tt-secondary-btn { background: transparent; color: #777; border: 1px solid #ddd; }
        .tt-dropdown-wrapper { position: relative; width: 100%; margin-bottom: 14px; }
        .tt-dropdown-list { display: none; position: absolute; top: 100%; left: 0; right: 0; background: #fff; border: 1px solid #ccc; max-height: 200px; overflow-y: auto; z-index: 100; border-radius: 0 0 8px 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); }
        .tt-dropdown-item { padding: 10px 12px; cursor: pointer; font-size: 13px; border-bottom: 1px solid #eee; }
        .tt-dropdown-item:hover { background: rgba(51, 144, 236, 0.1); }
        
        .tt-target-chat-item { display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid #eee; background:#fff; border-radius:6px; margin-bottom:6px; box-shadow:0 1px 3px rgba(0,0,0,0.05); }
        .tt-chat-avatar { width:32px; height:32px; border-radius:50%; color:#fff; display:flex; justify-content:center; align-items:center; font-weight:bold; font-size:16px; }
        .tt-chat-name { font-size: 14px; font-weight: 600; color: var(--text-color, #333); }
        .tt-chat-id { font-size: 11px; color: #888; margin-top: 2px; }
        
        .tt-inline-btn { cursor: pointer; color: #3390ec; font-size: 12px; margin-left: 8px; opacity: 0.7; font-weight: bold; background: rgba(51,144,236,0.1); padding: 2px 6px; border-radius: 4px; }
        .tt-inline-btn:hover { opacity: 1; }
        .custom-translation { margin-top: 6px; padding-top: 6px; border-top: 1px dashed rgba(128,128,128,0.3); font-size: 0.95em; color: var(--text-color, #333); }
        .custom-translation.loading { color: #3390ec; font-style: italic; font-size: 0.85em; }
        .tt-translated-mark { opacity: 0.5; font-size: 0.85em; margin-left: 6px; user-select: none; font-weight: 500; }
        .tt-log-list { max-height: 260px; overflow-y: auto; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 8px; }
        .tt-log-item { border-bottom: 1px solid #eee; padding: 8px 4px; }
        .tt-log-expand-btn { color:#3390ec; cursor:pointer; font-size:11px; user-select:none; }
        .tt-log-expand-btn:hover { text-decoration:underline; }
        .tt-log-details { display:none; background:#f0f0f0; padding:6px; margin-top:4px; border-radius:4px; font-family:monospace; font-size:10px; max-height:150px; overflow-y: auto; white-space:pre-wrap; word-break:break-all; }
    `);

    let curH = window.location.hash;
    setInterval(() => {
        if (window.location.hash !== curH) {
            curH = window.location.hash; updateFloatButtonsVisibility();
            if (isTargetChat()) {
                const info = getCurrentChatInfo(); const idx = settings.targetChats.findIndex(c => c.id === info.id);
                if (idx > -1 && settings.targetChats[idx].name.startsWith('Chat ') && info.name !== 'Unknown') { settings.targetChats[idx].name = info.name; GM_setValue('tg_translator_settings', settings); }
                setTimeout(scanAndRenderDOM, 800); setTimeout(scanAndRenderDOM, 2000);
            } else setTimeout(cleanupDOM, 800);
        }
    }, 500);

    const observer = new MutationObserver(async (mutations) => {
        if (!isTargetChat()) return;
        const chatInfo = getCurrentChatInfo();
        const auto = settings.targetChats.find(c => c.id === chatInfo.id)?.auto || false;
        
        let tasks = [];

        for (const mutation of mutations) {
            if (mutation.addedNodes.length > 0) {
                mutation.addedNodes.forEach(node => {
                    if (node.nodeType === 1) {
                        const messages = node.classList.contains('Message') ? [node] : node.querySelectorAll('.Message');
                        messages.forEach(msgNode => {
                            tasks.push(async () => {
                                if (isOwnMessage(msgNode)) return;
                                const msgId = msgNode.getAttribute('data-message-id'); const content = msgNode.querySelector('.text-content'); if (!msgId || !content) return;
                                const textEl = msgNode.querySelector('.translatable-message') || content;
                                let raw = extractCleanText(textEl); if (getPureText(raw) === '') return;
                                
                                const cached = await db.get('translations', `${chatInfo.id}_${msgId}`);
                                if (cached) { if (!content.querySelector('.custom-translation')) renderResult(msgId, cached.text); }
                                else if (!content.querySelector('.tt-inline-btn') && !content.querySelector('.custom-translation')) {
                                    pushToDetectQueue(msgId, raw, chatInfo, auto, 'Auto');
                                }
                            });
                        });
                    }
                });
            }
        }
        
        if (tasks.length > 0) {
            await Promise.all(tasks.map(t => t()));
        }
    });

    createFloatingButtons();
    observer.observe(document.getElementById('root') || document.body, { childList: true, subtree: true });
    setTimeout(scanAndRenderDOM, 2000);

})();