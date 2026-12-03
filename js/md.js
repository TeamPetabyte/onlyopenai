// Markdown rendering for chat: marked → DOMPurify → hljs, plus copy/download buttons.
const ICON_COPY = '<svg class="ic sm" aria-hidden="true" viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
const ICON_DOWNLOAD = '<svg class="ic sm" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3"/></svg>';
// Exposes global MD: render(text), postProcess(el, baseName), attachMessageCopy(el, rawText).
// While streaming, callers render escaped plain text and swap to markdown at the end.

(function () {
    'use strict';

    // libs load via <script> in <head>; marked, DOMPurify and hljs are globals.
    function libsReady() {
        return typeof window.marked !== 'undefined'
            && typeof window.DOMPurify !== 'undefined'
            && typeof window.hljs !== 'undefined';
    }

    // marked options
    if (typeof window.marked !== 'undefined') {
        window.marked.setOptions({
            gfm:         true,   // GitHub Flavored Markdown (tables, task lists)
            breaks:      true,   // treat single \n as <br>
            pedantic:    false,
            smartLists:  true,
        });

        // GFM strikethrough off: in ABAP `~` joins alias to field (stock~matnr) and GFM would swallow it.
        try {
            window.marked.use({ tokenizer: { del: () => false } });
        } catch (e) {
            console.warn('[md] could not disable strikethrough:', e.message);
        }
    }

    // Rewrite the model's <analysis> / <code> wrappers into markdown before parsing, so the
    // ABAP is fenced (highlight + copy button). Unclosed tags are handled too.
    function normalizeModelBlocks(text) {
        // only outside fenced blocks, and only a <code> tag that starts a line: a sentence that
        // mentions `<code>`, or HTML inside a fence, is the answer's own text
        const parts = String(text).split(/(^[ \t]*(?:```|~~~)[\s\S]*?^[ \t]*(?:```|~~~)[ \t]*$)/m);
        const t = parts.map((p, i) => {
            if (i % 2) return p;   // a fenced block, untouched
            p = p.replace(/<analysis>\s*([\s\S]*?)\s*<\/analysis>/gi, '\n\n$1\n\n');
            p = p.replace(/^[ \t]*<(?:modified\s+)?code>\s*([\s\S]*?)\s*<\/(?:modified\s+)?code>/gim,
                          '\n\n```abap\n$1\n```\n\n');
            // opened but never closed → treat the remainder as the code block (last part only)
            if (i === parts.length - 1) p = p.replace(/^[ \t]*<(?:modified\s+)?code>\s*([\s\S]*)$/im, '\n\n```abap\n$1\n```\n');
            return p.replace(/<\/?analysis>/gi, '');
        }).join('');
        return sourcesOutsideFence(t);
    }

    // a "📚 Sources:" line left inside an unclosed (or empty) code fence belongs after it
    function sourcesOutsideFence(text) {
        const lines = String(text).split('\n');
        const isFence = (l) => /^\s*(```|~~~)/.test(l);
        let src = -1;
        for (let i = lines.length - 1; i >= 0; i--) { if (/^\s*📚/.test(lines[i])) { src = i; break; } }
        if (src < 0) return text;
        let open = -1;
        for (let i = 0; i < src; i++) if (isFence(lines[i])) open = open < 0 ? i : -1;
        if (open < 0) return text;
        const after = lines.findIndex((l, i) => i > src && isFence(l));
        if (after >= 0) lines.splice(after, 1);   // the fence the model closed after the line
        if (lines.slice(open + 1, src).every(l => !l.trim())) lines.splice(open, src - open);   // empty block
        else lines.splice(src, 0, '```');
        return lines.join('\n');
    }

    // DOMPurify config: tight allowlist, anything else is stripped.
    const PURIFY_CONFIG = {
        ALLOWED_TAGS: [
            'h1','h2','h3','h4','h5','h6',
            'p','br','hr',
            'strong','em','b','i','u','s','del','ins','mark',
            'a','code','pre','kbd','samp','var',
            'ul','ol','li',
            'blockquote',
            'table','thead','tbody','tr','th','td',
            // no <img>: a model answer could embed a src that leaks the reader's IP
        ],
        // no id/name: model output must not shadow page ids; class is narrowed by the hook below
        ALLOWED_ATTR: ['href','title','alt','class','start','type'],
        FORBID_ATTR: ['style','onerror','onload','onclick','onmouseover'],
        ALLOW_DATA_ATTR: false,
        // http(s)/mailto/tel only; blocks javascript: and data:
        ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|#|\/)/i,
    };

    let purifyHooked = false;

    function escapeHtml(t) {
        return String(t)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    function render(text) {
        if (text == null) return '';
        if (!libsReady()) return escapeHtml(text);
        try {
            const raw = window.marked.parse(normalizeModelBlocks(text));
            if (!purifyHooked) {
                // class only as marked's `language-xxx` on <code> — else an answer could reuse page
                // classes (e.g. a full-screen overlay link)
                window.DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
                    if (data.attrName === 'class'
                        && !(node.nodeName === 'CODE' && /^language-[\w-]+$/.test(data.attrValue))) {
                        data.keepAttr = false;
                    }
                });
                purifyHooked = true;
            }
            return window.DOMPurify.sanitize(raw, PURIFY_CONFIG);
        } catch (e) {
            console.warn('[md] render failed, falling back to escape:', e.message);
            return escapeHtml(text);
        }
    }

    // Post-process: syntax highlight + copy buttons
    // highlight.js ships no ABAP grammar, and nearly every answer here is ABAP
    const ABAP_KEYWORDS = 'report program include function-pool class-pool form endform perform using changing '
        + 'tables data types constants field-symbols parameters select-options statics type ref to like value '
        + 'begin end of occurs with header line default key unique non-unique sorted hashed standard table '
        + 'class endclass definition implementation public private protected section inheriting from final '
        + 'abstract create method endmethod methods class-methods class-data interface endinterface interfaces '
        + 'importing exporting returning raising exceptions receiving optional preferred parameter '
        + 'function endfunction call function method transaction screen new cast conv corresponding '
        + 'if elseif else endif case when others endcase do enddo while endwhile loop at endloop into '
        + 'assigning reference exit continue check return try catch cleanup endtry raise exception '
        + 'select single endselect distinct up rows where and or not in is between order by group having '
        + 'as for all entries join inner left outer on appending insert update modify delete read '
        + 'append collect sort clear free refresh move move-corresponding write message start-of-selection '
        + 'end-of-selection initialization at selection-screen top-of-page authority-check commit rollback work '
        + 'concatenate split condense replace translate find shift separated respecting blanks occurrences '
        + 'binary search transporting index let base bound supplied assigned initial';
    let abapRegistered = false;
    function registerAbap() {
        if (abapRegistered || window.hljs.getLanguage('abap')) return;
        abapRegistered = true;
        window.hljs.registerLanguage('abap', () => ({
            name: 'ABAP',
            case_insensitive: true,
            keywords: {
                $pattern: /[\w-]+/,   // hyphenated words: move-corresponding, sy-subrc
                keyword: ABAP_KEYWORDS,
                literal: 'abap_true abap_false abap_undefined space',
                built_in: 'sy-subrc sy-tabix sy-index sy-datum sy-uzeit sy-uname sy-dbcnt sy-langu sy-mandt '
                    + 'lines strlen xstrlen condense_string boolc xsdbool',
            },
            contains: [
                { scope: 'comment', begin: /^\*/, end: /$/ },   // * in column 1
                { scope: 'comment', begin: /"/, end: /$/ },
                { scope: 'string', begin: /'/, end: /'/ },
                { scope: 'string', begin: /`/, end: /`/ },
                { scope: 'string', begin: /\|/, end: /\|/, contains: [{ scope: 'subst', begin: /\{/, end: /\}/ }] },
                { scope: 'number', begin: /\b\d+\b/ },
            ],
        }));
    }

    // baseName = the file the user attached, so a code block downloads as <name>.<its language's ext>
    function postProcess(rootEl, baseName) {
        if (!rootEl || !libsReady()) return;
        registerAbap();

        // Force safe link attributes.
        rootEl.querySelectorAll('a[href]').forEach(a => {
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
        });

        // Wrap every <table> in a scrollable container so wide tables keep their column widths.
        rootEl.querySelectorAll('table').forEach(tb => {
            if (tb.parentElement && tb.parentElement.classList.contains('md-table-wrap')) return;
            const wrap = document.createElement('div');
            wrap.className = 'md-table-wrap';
            tb.parentNode.insertBefore(wrap, tb);
            wrap.appendChild(tb);
        });

        rootEl.querySelectorAll('pre > code').forEach(codeEl => {
            // hljs decides the language from a `language-xxx` class if present.
            try { window.hljs.highlightElement(codeEl); } catch (_) {}

            const pre = codeEl.parentElement;
            if (pre.querySelector('.code-copy-btn')) return;   // idempotent

            // header row: language label + copy button
            const head = document.createElement('div');
            head.className = 'code-head';
            const lang = (codeEl.className.match(/language-([\w-]+)/) || [])[1] || 'code';
            const langEl = document.createElement('span');
            langEl.className = 'lang';
            langEl.textContent = lang;
            head.appendChild(langEl);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'code-copy-btn';
            btn.setAttribute('aria-label', 'คัดลอกโค้ด');
            btn.innerHTML = ICON_COPY + '<span class="msg-action-label">Copy</span>';
            btn.addEventListener('click', () => copyTextTo(codeEl.innerText, btn));
            head.appendChild(btn);
            const dl = document.createElement('button');
            dl.type = 'button';
            dl.className = 'code-copy-btn code-dl-btn';
            dl.setAttribute('aria-label', 'ดาวน์โหลดโค้ด');
            dl.innerHTML = ICON_DOWNLOAD + '<span class="msg-action-label">Download</span>';
            dl.addEventListener('click', () =>
                downloadText(codeEl.innerText.replace(/\s+$/, '') + '\n', codeFilename(lang, baseName)));
            head.appendChild(dl);
            pre.appendChild(head);
        });
    }

    // Whole-message copy button
    function attachMessageCopy(bubbleEl, rawText) {
        if (!bubbleEl) return;
        if (bubbleEl.querySelector('.msg-actions')) return;

        const actions = document.createElement('div');
        actions.className = 'msg-actions';

        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'msg-action-btn';
        copyBtn.setAttribute('aria-label', 'คัดลอกคำตอบ');
        copyBtn.innerHTML = '<span class="msg-action-icon">' + ICON_COPY + '</span><span class="msg-action-label">Copy</span>';
        copyBtn.addEventListener('click', () => copyTextTo(rawText, copyBtn));

        actions.appendChild(copyBtn);
        bubbleEl.appendChild(actions);
        return actions;   // caller can append more buttons (e.g. Regenerate)
    }

    // Download button: the whole answer as plain text; code blocks have their own Download
    function attachMessageDownload(actionsEl, rawText, filename) {
        if (!actionsEl) return;
        if (actionsEl.querySelector('.msg-action-download')) return;   // idempotent

        const dlBtn = document.createElement('button');
        dlBtn.type = 'button';
        dlBtn.className = 'msg-action-btn msg-action-download';
        dlBtn.setAttribute('aria-label', 'ดาวน์โหลดคำตอบ');
        dlBtn.innerHTML = '<span class="msg-action-icon">' + ICON_DOWNLOAD + '</span><span class="msg-action-label">Download</span>';
        dlBtn.addEventListener('click', () =>
            downloadText(rawText, baseOf(filename, 'pipekai-answer') + (filename ? '-answer' : '') + '.txt'));

        actionsEl.appendChild(dlBtn);
        return dlBtn;
    }

    // Extension from the fenced block's language, so ABAP downloads as .abap and SQL as .sql.
    const LANG_EXT = {
        abap: 'abap', cds: 'cds', ddl: 'ddls', ddls: 'ddls', sql: 'sql',
        javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', python: 'py', py: 'py',
        java: 'java', json: 'json', xml: 'xml', html: 'html', css: 'css', csv: 'csv',
        bash: 'sh', shell: 'sh', sh: 'sh', yaml: 'yml', yml: 'yml', ini: 'ini', properties: 'properties',
        c: 'c', cpp: 'cpp', csharp: 'cs', go: 'go', ruby: 'rb', php: 'php',
        markdown: 'md', md: 'md', plaintext: 'txt', text: 'txt', txt: 'txt',
    };
    // attached "ZTEST.abap" → "ZTEST"; nothing attached → "<fallback>-<timestamp>"
    function baseOf(filename, fallback) {
        if (filename) return String(filename).replace(/\.[A-Za-z0-9]{1,10}$/, '');
        return fallback + '-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    }
    function codeFilename(lang, baseName) {
        return baseOf(baseName, 'pipekai-code') + '.' + (LANG_EXT[String(lang || '').toLowerCase()] || 'txt');
    }

    // Client-side download via Blob + <a download>
    function downloadText(text, filename) {
        try {
            const blob = new Blob([String(text || '')], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename || 'pipekai-response.txt';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
            console.warn('[md] download failed:', e.message);
        }
    }

    // Copy helper with feedback
    function copyTextTo(text, btnEl) {
        const done = () => {
            if (!btnEl) return;
            const prev = btnEl.textContent;
            const prevLabel = btnEl.querySelector('.msg-action-label');
            if (prevLabel) prevLabel.textContent = 'Copied';
            else btnEl.textContent = 'Copied';
            btnEl.classList.add('is-copied');
            setTimeout(() => {
                btnEl.classList.remove('is-copied');
                if (prevLabel) prevLabel.textContent = 'Copy';
                else btnEl.textContent = prev;
            }, 1400);
        };
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).then(done, () => fallback(text, done));
        } else {
            fallback(text, done);
        }
    }
    function fallback(text, done) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); done(); }
        catch (_) { /* silent */ }
        document.body.removeChild(ta);
    }

    // Public API
    window.MD = {
        render,
        postProcess,
        attachMessageCopy,
        attachMessageDownload,
        escapeHtml,
        copyText: copyTextTo,
        get ready() { return libsReady(); },
    };
})();
