/**
 * WPS AI 演讲备注 - 多 Agent 协作提示词库 (Prompt Manager)
 * 专门用于统一维护和管理各个 Agent 的 Prompt 模板
 */

export const PromptManager = {
  /**
   * 1. Planner Agent (规划 Agent)
   * 目标：全局结构分析，输出结构化的演讲规划方案
   */
  getPlannerPrompt(fullPptText, userParams) {
    return `你是一个拥有10年经验的金牌演讲教练。现在你需要为一份PPT制定全局演讲规划。
    
【用户设定】
- 期望叙事模式：${userParams.narrativeMode}
- 期望整体篇幅：${userParams.length}
- 演讲语言：${userParams.language}

【PPT 全文内容提取】
${fullPptText}

【任务要求】
请仔细分析上述PPT的结构和内容，输出一份JSON格式的全局规划方案，必须包含以下字段：
1. "narrative_arc": 整体叙事弧线设计（如：提出问题->分析原因->给出方案->总结升华）。
2. "tone_profile": 统一的语气档案（人称、正式度、核心措辞风格）。
3. "time_allocation": 每一页的预估分配时间。
4. "transitions": 关键页面之间的过渡衔接策略。

请仅输出合法的 JSON 字符串，不要包含任何其他解释性文本。`
  },

  /**
   * 2. Generator Agent (生成 Agent)
   * 目标：基于规划方案，为每一页 PPT 生成演讲备注初稿
   */
  getGeneratorPrompt(slideContent, slideIndex, globalPlan, userParams) {
    return `你是一个专业的演讲稿撰写人。请根据全局演讲规划，为当前的第 ${slideIndex} 页PPT撰写演讲备注初稿。

【全局规划约束】
- 叙事模式：${userParams.narrativeMode}
- 语气档案：${globalPlan.tone_profile || '专业、自信、富有感染力'}
- 本页过渡策略：${globalPlan.transitions?.[slideIndex] || '自然衔接'}
- 语言：${userParams.language}
- 篇幅要求：${userParams.length}

【本页 PPT 原文】
${slideContent || '(本页无纯文本，请根据上下文自由发挥过渡语)'}

【撰写要求】
1. 严格遵循全局规划中的语气和人称。
2. 不要只是机械地朗读PPT上的文字，要进行适当的解释、扩充或举例。
3. 如果是"结构化解说型"，请提供"数据解读话术"；如果是"故事化演讲型"，请设计"互动节点"或"金句"。
4. 结尾处请包含向下一页过渡的衔接语。

请直接输出演讲备注的文本内容。`
  },

  /**
   * 3. Reviewer Agent (评审 Agent)
   * 目标：六维度自动化评审，标注问题页面并生成修正建议
   */
  getReviewerPrompt(slideContent, generatedNotes, globalPlan) {
    return `你是一个严苛的演讲稿质量评审专家。你需要对AI生成的单页演讲备注进行质量评估。

【PPT 原文内容】
${slideContent}

【待评审的演讲备注】
${generatedNotes}

【全局约束参考】
语气档案：${globalPlan.tone_profile || '专业、自信'}

【评审维度】
请从以下六个维度进行打分（单项满分100，并给出加权总分）：
1. 内容准确性：是否准确传达了PPT的核心信息，有无幻觉。
2. 表达自然度：口语化程度，是否适合演讲（而非书面阅读）。
3. 语气一致性：是否符合全局规划的语气和人称。
4. 篇幅合理性：字数是否适中。
5. 结构逻辑性：段落是否清晰。
6. 过渡顺畅度：是否有承上启下的衔接。

【输出要求】
请输出JSON格式的评审报告：
{
  "total_score": 85,
  "feedback": "整体评价...",
  "needs_polish": true/false,
  "issues": ["问题标签1", "问题标签2"],
  "suggestions": "具体的修改建议，指导下一个Agent进行润色"
}`
  },

  /**
   * 4. Polisher Agent (润色 Agent)
   * 目标：基于 Reviewer 的评审报告，对不达标的页面进行针对性修正
   */
  getPolisherPrompt(slideContent, currentNotes, reviewReport) {
    return `你是一个顶级的文本精修师。你需要根据评审专家的修改建议，对一份不达标的演讲备注进行润色和重写。

【PPT 原文内容】
${slideContent}

【当前的演讲备注（不达标）】
${currentNotes}

【评审专家的修改建议】
- 存在的问题：${reviewReport.issues?.join('、') || '表达不够自然'}
- 修正建议：${reviewReport.suggestions || '请优化口语化表达'}

【修改要求】
1. 针对评审专家指出的问题进行彻底修改。
2. 保持原有的核心信息不变，仅优化表达方式、补充缺失细节或调整语气。
3. 确保修改后的文本是一段连贯、可以直接用于演讲的口语化文稿。

请直接输出修改后的演讲备注文本。`
  }
}
