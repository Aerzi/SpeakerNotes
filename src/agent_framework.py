import operator
import copy
from typing import TypedDict, List, Dict, Any, Annotated
from langgraph.graph import StateGraph, END

# ==========================================
# 1. Define State (状态定义)
# ==========================================

class PageState(TypedDict):
    page_number: int
    original_content: str
    generated_notes: str
    review_score: float
    review_feedback: str
    needs_polish: bool
    polish_iterations: int
    needs_manual_confirm: bool

class AgentState(TypedDict):
    # Input
    ppt_content: List[Dict[str, Any]]
    user_params: Dict[str, Any]
    
    # Planner Output
    plan: Dict[str, Any]
    
    # Generator Output
    pages: List[PageState]
    
    # Reviewer Output
    global_score: float
    needs_regeneration: bool
    regeneration_iterations: int
    
    # Export Output
    export_status: str

# ==========================================
# 2. Define Nodes (节点定义 - 各个Agent)
# ==========================================

def planner_agent(state: AgentState) -> AgentState:
    """
    Planner Agent (规划 Agent)
    定位：流水线的"大脑"，全局结构分析，输出结构化的演讲规划方案。
    """
    print("--- [Planner Agent] 正在进行全局规划 ---")
    # 模拟输出规划
    plan = {
        "narrative_mode": "模式 A：结构化解说型",
        "time_allocation": {1: "1min", 2: "2min"},
        "transitions": {1: "接下来我们看详细数据"}
    }
    return {"plan": plan}

def generator_agent(state: AgentState) -> AgentState:
    """
    Generator Agent (生成 Agent)
    定位：流水线的"执行者"，基于规划方案，为每一页 PPT 生成演讲备注。
    """
    print(f"--- [Generator Agent] 正在生成初稿 (重生成轮次: {state.get('regeneration_iterations', 0)}) ---")
    
    # 深拷贝避免直接修改原状态
    pages = copy.deepcopy(state.get("pages", []))
    
    if not pages:
        for i, ppt_page in enumerate(state.get("ppt_content", [])):
            pages.append({
                "page_number": i + 1,
                "original_content": ppt_page.get("content", ""),
                "generated_notes": f"这是第 {i+1} 页的生成初稿",
                "review_score": 0.0,
                "review_feedback": "",
                "needs_polish": False,
                "polish_iterations": 0,
                "needs_manual_confirm": False
            })
    else:
        # 如果是重生成，更新内容
        for page in pages:
            page["generated_notes"] = f"这是重新生成的第 {page['page_number']} 页内容"
            
    # 增加重生成计数
    regen_count = state.get("regeneration_iterations", 0)
    if state.get("needs_regeneration"):
        regen_count += 1

    return {"pages": pages, "regeneration_iterations": regen_count, "needs_regeneration": False}

def reviewer_agent(state: AgentState) -> AgentState:
    """
    Reviewer Agent (评审 Agent)
    定位：流水线的"质量守门人"，六维度评审，标注问题页面并生成修正建议。
    """
    print("--- [Reviewer Agent] 正在进行多维度质量评审 ---")
    pages = copy.deepcopy(state.get("pages", []))
    
    # 模拟评审逻辑
    global_score = 85.0
    needs_regeneration = False
    
    for page in pages:
        # 模拟：假设某页评分低，需要润色，但最多润色 2 轮
        if page["polish_iterations"] < 2 and "初稿" in page["generated_notes"]:
            page["needs_polish"] = True
            page["review_score"] = 60.0
            page["review_feedback"] = "内容略显空洞，需要补充细节。"
        else:
            page["needs_polish"] = False
            page["review_score"] = 90.0
            page["review_feedback"] = "符合要求。"
            
        # 如果超过两轮仍不达标，标记人工确认
        if page["polish_iterations"] >= 2 and page["review_score"] < 80.0:
            page["needs_manual_confirm"] = True

    # 模拟：如果全局评分极低，触发重生成 (全文最多重生成 1 轮)
    if global_score < 60.0 and state.get("regeneration_iterations", 0) < 1:
        needs_regeneration = True

    return {
        "pages": pages,
        "global_score": global_score,
        "needs_regeneration": needs_regeneration
    }

def polisher_agent(state: AgentState) -> AgentState:
    """
    Polisher Agent (润色 Agent)
    定位：流水线的"精修师"，基于评审报告，对不达标的页面进行针对性修正。
    """
    print("--- [Polisher Agent] 正在对不达标页面进行精修润色 ---")
    pages = copy.deepcopy(state.get("pages", []))
    
    for page in pages:
        if page["needs_polish"] and page["polish_iterations"] < 2:
            page["generated_notes"] += " (已进行针对性润色)"
            page["polish_iterations"] += 1
            page["needs_polish"] = False
            
    return {"pages": pages}

def export_agent(state: AgentState) -> AgentState:
    """
    Export Agent (导出 Agent)
    定位：处理用户确认使用后的所有后置操作，容错重试和格式适配。
    """
    print("--- [Export Agent] 正在执行导出和后置操作 ---")
    # 模拟导出成功
    return {"export_status": "SUCCESS"}

# ==========================================
# 3. Define Edges & Routing (边与路由逻辑)
# ==========================================

def check_review_results(state: AgentState) -> str:
    """
    根据 Reviewer 的结果决定下一步走向
    """
    # 1. 检查是否需要全文重生成 (最多 1 轮)
    if state.get("needs_regeneration") and state.get("regeneration_iterations", 0) < 1:
        print("=> 路由: 触发全文重生成")
        return "generator"
        
    # 2. 检查是否有页面需要润色 (单页最多 2 轮)
    pages = state.get("pages", [])
    needs_polish = any(p.get("needs_polish") for p in pages)
    if needs_polish:
        print("=> 路由: 触发局部润色")
        return "polisher"
        
    # 3. 都不需要，则进入导出环节
    print("=> 路由: 质量达标，进入导出环节")
    return "export"

# ==========================================
# 4. Build Graph (构建工作流图)
# ==========================================

def build_agent_graph() -> StateGraph:
    workflow = StateGraph(AgentState)

    # 添加节点
    workflow.add_node("planner", planner_agent)
    workflow.add_node("generator", generator_agent)
    workflow.add_node("reviewer", reviewer_agent)
    workflow.add_node("polisher", polisher_agent)
    workflow.add_node("export", export_agent)

    # 定义边
    workflow.set_entry_point("planner")
    workflow.add_edge("planner", "generator")
    workflow.add_edge("generator", "reviewer")
    
    # 条件路由
    workflow.add_conditional_edges(
        "reviewer",
        check_review_results,
        {
            "generator": "generator",
            "polisher": "polisher",
            "export": "export"
        }
    )
    
    # 润色后重新评审
    workflow.add_edge("polisher", "reviewer")
    
    # 导出后结束
    workflow.add_edge("export", END)

    # 编译图
    app = workflow.compile()
    return app

# ==========================================
# 5. Run Example (运行示例)
# ==========================================

if __name__ == "__main__":
    app = build_agent_graph()
    
    # 初始状态
    initial_state = AgentState(
        ppt_content=[
            {"content": "第一页：项目背景"},
            {"content": "第二页：核心数据"}
        ],
        user_params={
            "style": "商务汇报",
            "length": "适中",
            "language": "中文"
        },
        plan={},
        pages=[],
        global_score=0.0,
        needs_regeneration=False,
        regeneration_iterations=0,
        export_status=""
    )
    
    print("=== 开始执行 Agent 流水线 ===\n")
    for output in app.stream(initial_state):
        # 打印每个节点的输出键
        for key, value in output.items():
            print(f"节点 [{key}] 执行完毕。")
        print("-" * 30)
    
    print("\n=== 最终状态 ===")
    final_state = app.invoke(initial_state)
    for page in final_state["pages"]:
        print(f"第 {page['page_number']} 页: {page['generated_notes']} (润色次数: {page['polish_iterations']})")
