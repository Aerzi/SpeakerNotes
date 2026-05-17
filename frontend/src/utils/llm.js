const API_URL = 'https://api2.gemai.cc/v1/chat/completions';
const API_KEY = 'sk-eJXWOxxOdByMjBDvv4jXZnJvOfzTR3Ry0IBaiCD6wUOR7pOd';
const MODEL = '[福利]gemini-3-flash-preview';

/**
 * 调用 LLM API
 * @param {string} prompt - 提示词
 * @param {boolean} isJson - 是否期望返回 JSON 格式
 * @returns {Promise<string|Object>}
 */
export async function callLLM(prompt, isJson = false) {
  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`API Error ${response.status}: ${errText}`);
    }

    const data = await response.json();
    let content = data.choices[0].message.content;

    if (isJson) {
      // 尝试清理可能包含的 markdown 格式 (如 ```json ... ```)
      content = content.replace(/```json/g, '').replace(/```/g, '').trim();
      // 寻找第一个 { 和最后一个 }，确保解析的是纯 JSON 对象
      const start = content.indexOf('{');
      const end = content.lastIndexOf('}');
      if (start !== -1 && end !== -1) {
        content = content.substring(start, end + 1);
      }
      return JSON.parse(content);
    }

    return content.trim();
  } catch (error) {
    console.error('LLM API Call failed:', error);
    throw error;
  }
}
