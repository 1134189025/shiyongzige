import React, { useState } from "react";

const resultText = {
  eligible: "有试用资格",
  "not-eligible": "暂无试用资格",
  "jwt-expired": "Token 已过期",
  invalid: "Token 无效",
};

function extractTokens(input) {
  const text = String(input || "");
  const tokens = new Set();
  const jwtMatches = text.match(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{1,}/g) || [];

  for (const token of jwtMatches) {
    tokens.add(token);
  }

  try {
    const parsed = JSON.parse(text);
    const stack = [parsed];

    while (stack.length) {
      const item = stack.pop();
      if (!item || typeof item !== "object") continue;

      for (const [key, value] of Object.entries(item)) {
        if (/^access_?token$/i.test(key) && typeof value === "string") {
          tokens.add(value.replace(/^Bearer\s+/i, "").trim());
        }
        if (value && typeof value === "object") stack.push(value);
      }
    }
  } catch {
    // 支持直接粘贴 token 或混合文本，JSON 解析失败时走正则提取。
  }

  return Array.from(tokens);
}

function App() {
  const [input, setInput] = useState("");
  const [results, setResults] = useState([]);
  const [message, setMessage] = useState("检测结果会显示在这里");
  const [isChecking, setIsChecking] = useState(false);

  async function checkEligibility() {
    const tokens = extractTokens(input);

    if (!tokens.length) {
      setResults([]);
      setMessage("未识别到有效 Token，请粘贴 auth/session JSON 或 accessToken。");
      return;
    }

    setIsChecking(true);
    setMessage("正在检测...");

    try {
      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tokens }),
      });
      const payload = await response.json();

      if (!response.ok || !payload.results) {
        throw new Error(payload.error || "检测失败");
      }

      setResults(payload.results);
      setMessage(`已完成 ${tokens.length} 个账号检测`);
    } catch (error) {
      setResults([]);
      setMessage(error.message || "检测失败，请稍后重试。");
    } finally {
      setIsChecking(false);
    }
  }

  return (
    <main className="page">
      <section className="card">
        <p className="eyebrow">试用资格检测</p>
        <h1>ChatGPT 试用资格检测</h1>
        <p className="intro">
          粘贴账号的 auth/session JSON 或 accessToken，系统会检测该账号是否符合当前试用优惠资格。
        </p>

        <label className="input-label" htmlFor="token-input">
          粘贴内容
        </label>
        <textarea
          id="token-input"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="粘贴 auth/session 返回的 JSON，或直接粘贴 eyJ... 开头的 accessToken"
          spellCheck="false"
        />

        <button type="button" onClick={checkEligibility} disabled={isChecking}>
          {isChecking ? "检测中..." : "开始检测"}
        </button>

        <section className="result-box" aria-live="polite">
          <div className="result-head">
            <h2>检测结果</h2>
          </div>

          {results.length ? (
            <div className="result-list">
              {results.map((item) => (
                <div className="result-item" key={`${item.account}-${item.id}`}>
                  <span>{item.account}</span>
                  <strong className={item.status}>{resultText[item.status] || "检测失败"}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="empty-result">{message}</p>
          )}
        </section>
      </section>
    </main>
  );
}

export default App;
