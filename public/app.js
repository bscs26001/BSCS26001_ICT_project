(() => {
  "use strict";

  const glassShell = document.getElementById("glass-shell");
  const chatViewport = document.getElementById("chat-viewport");
  const chatLog = document.getElementById("chat");
  const emptyState = document.getElementById("empty-state");
  const chatForm = document.getElementById("chat-form");
  const input = document.getElementById("input");
  const sendButton = document.getElementById("send");
  const newChatButton = document.getElementById("new-chat-btn");
  const statusPill = document.getElementById("status-pill");
  const statusText = document.getElementById("status-text");
  const promptChips = document.querySelectorAll(".prompt-chip");

  let sessionId = createSessionId();
  let isSending = false;

  function createSessionId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "session-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  }

  function formatTime(date) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function setStatus(state, label) {
    statusPill.classList.remove("is-thinking", "is-error");
    if (state === "thinking") statusPill.classList.add("is-thinking");
    if (state === "error") statusPill.classList.add("is-error");
    statusText.textContent = label;
  }

  function updateSendButtonState() {
    sendButton.disabled = isSending || input.value.trim().length === 0;
  }

  function autoResizeInput() {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 140) + "px";
  }

  function scrollToBottom() {
    chatViewport.scrollTop = chatViewport.scrollHeight;
  }

  function hideEmptyState() {
    if (!emptyState.classList.contains("is-hidden")) {
      emptyState.classList.add("is-hidden");
    }
  }

  // Safely render **bold**, `inline code`, paragraphs, and simple bullet lists without innerHTML.
  function appendInlineSegments(parent, line) {
    const tokenPattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    let lastIndex = 0;
    let match;

    while ((match = tokenPattern.exec(line)) !== null) {
      if (match.index > lastIndex) {
        parent.appendChild(
          document.createTextNode(line.slice(lastIndex, match.index))
        );
      }

      const token = match[0];
      if (token.startsWith("**") && token.endsWith("**")) {
        const strong = document.createElement("strong");
        strong.textContent = token.slice(2, -2);
        parent.appendChild(strong);
      } else if (token.startsWith("`") && token.endsWith("`")) {
        const code = document.createElement("code");
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      }

      lastIndex = tokenPattern.lastIndex;
    }

    if (lastIndex < line.length) {
      parent.appendChild(document.createTextNode(line.slice(lastIndex)));
    }
  }

  function renderFormattedText(container, text) {
    container.textContent = "";
    const blocks = text.split(/\n{2,}/);

    blocks.forEach((block) => {
      const lines = block.split("\n");
      const allBullets =
        lines.length > 0 && lines.every((l) => /^\s*[-*]\s+/.test(l));

      if (allBullets) {
        const ul = document.createElement("ul");
        lines.forEach((line) => {
          const li = document.createElement("li");
          appendInlineSegments(li, line.replace(/^\s*[-*]\s+/, ""));
          ul.appendChild(li);
        });
        container.appendChild(ul);
        return;
      }

      const p = document.createElement("p");
      lines.forEach((line, idx) => {
        if (idx > 0) p.appendChild(document.createElement("br"));
        appendInlineSegments(p, line);
      });
      container.appendChild(p);
    });
  }

  function createCopyButton(getText) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-btn";
    btn.textContent = "Copy";
    btn.setAttribute("aria-label", "Copy response");

    btn.addEventListener("click", async () => {
      const value = getText();
      if (!value) return;

      try {
        await navigator.clipboard.writeText(value);
        btn.textContent = "Copied";
      } catch {
        btn.textContent = "Failed";
      }

      setTimeout(() => {
        btn.textContent = "Copy";
      }, 1500);
    });

    return btn;
  }

  function addMessage(text, who, options = {}) {
    hideEmptyState();

    const row = document.createElement("div");
    row.className = "msg-row " + who;

    if (who === "bot") {
      const avatar = document.createElement("div");
      avatar.className = "avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = "AI";
      row.appendChild(avatar);
    }

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";

    const content = document.createElement("div");
    content.className = "msg-content";

    let rawText = text;

    if (options.thinking) {
      const dots = document.createElement("div");
      dots.className = "thinking-dots";
      dots.setAttribute("aria-label", "Thinking");
      for (let i = 0; i < 3; i++) {
        dots.appendChild(document.createElement("span"));
      }
      content.appendChild(dots);
    } else {
      renderFormattedText(content, text);
    }

    bubble.appendChild(content);

    const meta = document.createElement("div");
    meta.className = "msg-meta";

    const timeSpan = document.createElement("span");
    timeSpan.textContent = formatTime(new Date());

    if (who === "bot") {
      const copyBtn = createCopyButton(() => rawText);
      if (options.thinking) copyBtn.hidden = true;
      meta.appendChild(timeSpan);
      meta.appendChild(copyBtn);

      bubble._setAnswer = (answerText, isError = false) => {
        rawText = answerText;
        if (isError) row.classList.add("is-error");
        renderFormattedText(content, answerText);
        timeSpan.textContent = formatTime(new Date());
        copyBtn.hidden = isError;
        scrollToBottom();
      };
    } else {
      meta.appendChild(timeSpan);
    }

    bubble.appendChild(meta);
    row.appendChild(bubble);
    chatLog.appendChild(row);
    scrollToBottom();

    return bubble;
  }

  async function sendMessage(overrideText) {
    if (isSending) return;

    const message = (overrideText !== undefined ? overrideText : input.value).trim();
    if (!message) return;

    isSending = true;
    addMessage(message, "user");

    if (overrideText === undefined) {
      input.value = "";
      autoResizeInput();
    }

    updateSendButtonState();
    setStatus("thinking", "Thinking...");

    const replyBubble = addMessage("", "bot", { thinking: true });

    try {
      const response = await fetch("/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: message, session_id: sessionId })
      });

      if (!response.ok) {
        throw new Error("Server error " + response.status);
      }

      const data = await response.json();
      const answer = typeof data.answer === "string" && data.answer.trim()
        ? data.answer
        : "Sorry, I received an empty response.";

      replyBubble._setAnswer(answer, false);
      setStatus("ready", "Ready");
    } catch {
      replyBubble._setAnswer(
        "Unable to get a response right now. Please try again.",
        true
      );
      setStatus("error", "Connection issue");
    } finally {
      isSending = false;
      updateSendButtonState();
      input.focus();
    }
  }

  function resetChat() {
    if (isSending) return;
    sessionId = createSessionId();
    chatLog.textContent = "";
    emptyState.classList.remove("is-hidden");
    setStatus("ready", "Ready");
    input.value = "";
    autoResizeInput();
    updateSendButtonState();
    input.focus();
  }

  // Subtle specular pointer highlight on the liquid glass shell
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    glassShell.addEventListener("pointermove", (event) => {
      const rect = glassShell.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * 100;
      const y = ((event.clientY - rect.top) / rect.height) * 100;
      glassShell.style.setProperty("--pointer-x", x.toFixed(1) + "%");
      glassShell.style.setProperty("--pointer-y", y.toFixed(1) + "%");
    });
  }

  chatForm.addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage();
  });

  input.addEventListener("input", () => {
    autoResizeInput();
    updateSendButtonState();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  });

  newChatButton.addEventListener("click", resetChat);

  promptChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const prompt = chip.getAttribute("data-prompt");
      if (prompt) sendMessage(prompt);
    });
  });

  updateSendButtonState();
  input.focus();
})();
