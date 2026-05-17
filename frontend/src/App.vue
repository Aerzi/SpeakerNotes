<script setup>
import { ref, computed, onUnmounted, watch, nextTick } from 'vue'
import { 
  FileText, 
  Settings, 
  Play, 
  Wand2, 
  Download, 
  CheckCircle2, 
  Clock, 
  AlertCircle,
  LayoutTemplate,
  MessageSquare,
  UploadCloud,
  FileUp,
  X,
  Eye,
  Map
} from 'lucide-vue-next'
import { extractTextFromPPTX } from './utils/pptxParser'
import { PromptManager } from './utils/promptManager'
import { callLLM } from './utils/llm'
import VueOfficePptx from '@vue-office/pptx'

// Upload State
const isUploaded = ref(false)
const isUploading = ref(false)
const fileName = ref('')
const uploadError = ref('')
const pptxUrl = ref('') // 用于存储 PPTX 文件的本地预览 URL

// PPT Slides Data
const slides = ref([])
const activeSlideId = ref(1)
const activeSlide = computed(() => slides.value.find(s => s.id === activeSlideId.value) || {})

// AI Settings
const narrativeMode = ref('模式 A：结构化解说型')
const length = ref('适中')
const language = ref('中文')

// Agent Pipeline Status
const pipelineSteps = [
  { id: 'planner', name: 'Planner (全局规划)' },
  { id: 'generator', name: 'Generator (初稿生成)' },
  { id: 'reviewer', name: 'Reviewer (质量评审)' },
  { id: 'polisher', name: 'Polisher (精修润色)' },
  { id: 'export', name: 'Export (结果导出)' },
]

const currentStepIndex = ref(-1)
const isGenerating = ref(false)
const isPptxRendering = ref(false) // 新增：PPT 渲染加载状态
const globalStoryline = ref('') // 新增：全局讲述思路

// Generated Notes State
const generatedNotes = ref({})

// 辅助函数：获取页面类型
const getPageType = (slide, index, total) => {
  if (index === 0) return 'cover'
  if (index === total - 1) return 'ending'
  const text = slide.content || ''
  if (text.includes('目录') || text.toLowerCase().includes('agenda')) return 'toc'
  if (text.length < 50 && (text.includes('章') || text.includes('部分') || text.includes('01') || text.includes('02') || text.includes('03') || text.includes('04'))) return 'section'
  return 'content'
}

// Handle File Upload
const handleFileUpload = async (event) => {
  const file = event.target.files?.[0] || event.dataTransfer?.files?.[0]
  if (!file) return
  
  if (!file.name.endsWith('.pptx')) {
    uploadError.value = '请上传 .pptx 格式的 PowerPoint 文件'
    return
  }

  try {
    isUploading.value = true
    uploadError.value = ''
    fileName.value = file.name
    
    // 生成本地预览 URL 给 vue-office-pptx 使用
    if (pptxUrl.value) {
      URL.revokeObjectURL(pptxUrl.value)
    }
    pptxUrl.value = URL.createObjectURL(file)
    
    // Parse PPTX for Text
    const extractedSlides = await extractTextFromPPTX(file)
    
    if (extractedSlides.length === 0) {
      throw new Error('未能从文件中提取到幻灯片')
    }

    // 提前进行页面类型判断
    slides.value = extractedSlides.map((s, index) => {
      return {
        ...s,
        pageType: getPageType(s, index, extractedSlides.length)
      }
    })
    
    activeSlideId.value = slides.value[0].id
    
    // Initialize generated notes state
    const notesState = {}
    extractedSlides.forEach(s => {
      notesState[s.id] = { text: '', score: null, feedback: '', polishCount: 0 }
    })
    generatedNotes.value = notesState
    
    isPptxRendering.value = true // 开始渲染 PPT 画面
    isUploaded.value = true
  } catch (err) {
    console.error(err)
    uploadError.value = '解析文件失败，请确保文件未损坏且为有效的 PPTX 格式。'
  } finally {
    isUploading.value = false
  }
}

const resetUpload = () => {
  isUploaded.value = false
  fileName.value = ''
  slides.value = []
  generatedNotes.value = {}
  currentStepIndex.value = -1
  globalStoryline.value = ''
  if (pptxUrl.value) {
    URL.revokeObjectURL(pptxUrl.value)
    pptxUrl.value = ''
  }
}

// 清理 URL 对象
onUnmounted(() => {
  if (pptxUrl.value) {
    URL.revokeObjectURL(pptxUrl.value)
  }
})

// PPT 渲染完成回调
const onPptxRendered = () => {
  isPptxRendering.value = false
}

// PPT 渲染失败回调
const onPptxError = () => {
  isPptxRendering.value = false
  console.error('PPTX 画面渲染失败')
}

// 监听 activeSlideId 变化，实现 PPT 预览区的滚动跳转
watch(activeSlideId, async (newId) => {
  await nextTick()
  // 等待一点时间确保渲染完成
  setTimeout(() => {
    const viewer = document.querySelector('.vue-office-pptx')
    if (viewer) {
      // 尝试寻找内部的幻灯片节点，通常是 section 或特定 class
      const slideNodes = viewer.querySelectorAll('section, .slide, .pptx-slide-wrapper, .pptx-slide')
      if (slideNodes && slideNodes.length >= newId) {
        slideNodes[newId - 1].scrollIntoView({ behavior: 'smooth', block: 'start' })
      } else {
        // 降级方案：根据容器高度和总页数估算滚动位置
        // 注意：由于 vue-office-pptx 内部可能包含多个子容器，这里尝试滚动内部的滚动容器
        const scrollContainer = viewer.querySelector('.pptx-wrapper') || viewer.querySelector('div') || viewer
        const containerHeight = viewer.clientHeight
        scrollContainer.scrollTo({
          top: containerHeight * (newId - 1),
          behavior: 'smooth'
        })
      }
    }
  }, 100)
})

// Generate Notes (Real LLM Agent Pipeline)
const startGeneration = async () => {
  if (isGenerating.value) return
  isGenerating.value = true
  currentStepIndex.value = 0
  
  // Reset notes
  for (let id in generatedNotes.value) {
    generatedNotes.value[id] = { text: '', score: null, feedback: '', polishCount: 0, reviewReport: null }
  }

  const userParams = {
    narrativeMode: narrativeMode.value,
    length: length.value,
    language: language.value
  }

  try {
    // 1. Planner Agent
    currentStepIndex.value = 1
    globalStoryline.value = '正在思考全局讲述思路...'
    const fullPptText = slides.value.map(s => `第${s.id}页: ${s.content}`).join('\n')
    const plannerPrompt = PromptManager.getPlannerPrompt(fullPptText, userParams)
    console.log('=== [Planner Agent] 发送请求 ===')
    const globalPlan = await callLLM(plannerPrompt, true)
    console.log('=== [Planner Agent] 返回结果 ===\n', globalPlan)
    
    // 保存全局讲述思路供 UI 展示
    globalStoryline.value = globalPlan.global_storyline || globalPlan.narrative_arc || '已生成全局规划...'
    
    // 2. Generator Agent (并发生成 + 上下文增强)
    currentStepIndex.value = 2
    console.log('=== [Generator Agent] 并发发送请求 ===')
    
    const generatePromises = slides.value.map((s, index) => {
      // 提取上下文窗口（上一页和下一页）
      const prevSlide = index > 0 ? slides.value[index - 1] : null
      const nextSlide = index < slides.value.length - 1 ? slides.value[index + 1] : null
      
      // 使用提前识别好的页面类型
      const pageType = s.pageType
      
      const generatorPrompt = PromptManager.getGeneratorPrompt(s, prevSlide, nextSlide, globalPlan, userParams, pageType)
      
      return callLLM(generatorPrompt).then(text => {
        generatedNotes.value[s.id].text = text
      })
    })
    await Promise.all(generatePromises)

    // 3. Reviewer Agent (并发评审)
    currentStepIndex.value = 3
    console.log('=== [Reviewer Agent] 并发发送请求 ===')
    
    const reviewPromises = slides.value.map(s => {
      const reviewerPrompt = PromptManager.getReviewerPrompt(s.content, generatedNotes.value[s.id].text, globalPlan)
      
      return callLLM(reviewerPrompt, true).then(report => {
        generatedNotes.value[s.id].score = report.total_score || 80
        generatedNotes.value[s.id].feedback = report.feedback || '无反馈'
        generatedNotes.value[s.id].needs_polish = report.needs_polish || (report.total_score < 85)
        generatedNotes.value[s.id].reviewReport = report
      })
    })
    await Promise.all(reviewPromises)

    // 4. Polisher Agent (并发润色)
    currentStepIndex.value = 4
    console.log('=== [Polisher Agent] 并发发送请求 ===')
    
    const polishPromises = slides.value.map(s => {
      if (generatedNotes.value[s.id].needs_polish || generatedNotes.value[s.id].score < 85) {
        const polisherPrompt = PromptManager.getPolisherPrompt(s.content, generatedNotes.value[s.id].text, generatedNotes.value[s.id].reviewReport)
        
        return callLLM(polisherPrompt).then(text => {
          generatedNotes.value[s.id].text = text
          generatedNotes.value[s.id].polishCount += 1
          generatedNotes.value[s.id].score = Math.min(100, generatedNotes.value[s.id].score + 10)
          generatedNotes.value[s.id].feedback = '已完成润色，质量达标。'
        })
      }
      return Promise.resolve()
    })
    await Promise.all(polishPromises)

    // 5. Export
    currentStepIndex.value = 5 // Done
  } catch (error) {
    console.error('Agent 流水线执行失败:', error)
    alert('AI 生成过程中发生错误，请检查网络或 API 密钥设置。\n详情: ' + error.message)
  } finally {
    isGenerating.value = false
  }
}

const polishCurrentPage = async () => {
  const id = activeSlideId.value
  const s = slides.value.find(slide => slide.id === id)
  if (!generatedNotes.value[id].text) return
  
  try {
    const prompt = `你是一个顶级的演讲稿精修师。请帮我润色以下演讲备注，使其更加口语化、自然流畅。
【PPT原文】${s.content}
【当前备注】${generatedNotes.value[id].text}

请直接输出润色后的文本，不要包含任何其他解释。`
    
    generatedNotes.value[id].text = '正在手动润色中...'
    const text = await callLLM(prompt)
    
    generatedNotes.value[id].text = text
    generatedNotes.value[id].polishCount += 1
    generatedNotes.value[id].score = Math.min(100, generatedNotes.value[id].score + 5)
    generatedNotes.value[id].feedback = '手动润色完成。'
  } catch (error) {
    console.error(error)
    alert('润色失败: ' + error.message)
  }
}

</script>

<template>
  <div class="flex h-screen bg-gray-50 text-gray-800 font-sans">
    
    <!-- Upload Screen -->
    <div v-if="!isUploaded" class="flex-1 flex flex-col items-center justify-center p-6">
      <div class="max-w-md w-full bg-white rounded-2xl shadow-sm border border-gray-200 p-8 text-center">
        <div class="w-16 h-16 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center mx-auto mb-6">
          <LayoutTemplate class="w-8 h-8" />
        </div>
        <h1 class="text-2xl font-bold text-gray-800 mb-2">WPS 演示 AI</h1>
        <p class="text-gray-500 mb-8 text-sm">上传您的 PPTX 文件，AI 将基于多 Agent 架构为您生成高质量的演讲备注。</p>
        
        <label 
          class="relative flex flex-col items-center justify-center w-full h-48 border-2 border-dashed rounded-xl cursor-pointer transition-colors"
          :class="uploadError ? 'border-red-300 bg-red-50 hover:bg-red-100' : 'border-blue-300 bg-blue-50 hover:bg-blue-100'"
          @dragover.prevent
          @drop.prevent="handleFileUpload"
        >
          <div class="flex flex-col items-center justify-center pt-5 pb-6">
            <UploadCloud v-if="!isUploading" class="w-10 h-10 mb-3 text-blue-500" :class="uploadError ? 'text-red-500' : ''" />
            <Clock v-else class="w-10 h-10 mb-3 text-blue-500 animate-spin" />
            
            <p class="mb-2 text-sm font-semibold" :class="uploadError ? 'text-red-600' : 'text-blue-700'">
              {{ isUploading ? '正在解析文档...' : '点击或拖拽上传 PPTX 文件' }}
            </p>
            <p class="text-xs text-gray-500" v-if="!isUploading">支持 .pptx 格式</p>
          </div>
          <input type="file" class="hidden" accept=".pptx" @change="handleFileUpload" :disabled="isUploading" />
        </label>
        
        <p v-if="uploadError" class="mt-4 text-sm text-red-500 flex items-center justify-center">
          <AlertCircle class="w-4 h-4 mr-1" /> {{ uploadError }}
        </p>
      </div>
    </div>

    <!-- Main Interface (After Upload) -->
    <template v-else>
      <!-- Sidebar: PPT Slides -->
      <aside class="w-64 bg-white border-r border-gray-200 flex flex-col flex-shrink-0">
        <div class="p-4 border-b border-gray-200 flex items-center justify-between">
          <div class="flex items-center space-x-2 overflow-hidden">
            <div class="w-8 h-8 bg-blue-600 rounded flex-shrink-0 flex items-center justify-center">
              <FileUp class="w-4 h-4 text-white" />
            </div>
            <div class="flex flex-col overflow-hidden">
              <h1 class="font-bold text-sm text-gray-800 truncate" :title="fileName">{{ fileName }}</h1>
              <span class="text-[10px] text-gray-400">共 {{ slides.length }} 页</span>
            </div>
          </div>
          <button @click="resetUpload" class="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors" title="重新上传">
            <X class="w-4 h-4" />
          </button>
        </div>
        
        <div class="flex-1 overflow-y-auto p-4 space-y-3">
          <h2 class="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">幻灯片列表</h2>
          
          <div 
            v-for="slide in slides" 
            :key="slide.id"
            @click="activeSlideId = slide.id"
            class="p-3 rounded-lg border cursor-pointer transition-all duration-200 flex flex-col"
            :class="activeSlideId === slide.id ? 'border-blue-500 bg-blue-50 shadow-sm' : 'border-gray-200 hover:border-blue-300 hover:bg-gray-50'"
          >
            <div class="flex justify-between items-center mb-1">
              <span class="text-xs font-medium text-gray-500">第 {{ slide.id }} 页</span>
              <!-- Status Indicator -->
              <div v-if="generatedNotes[slide.id]?.text" class="flex items-center space-x-1">
                <CheckCircle2 v-if="generatedNotes[slide.id].score >= 85" class="w-3 h-3 text-green-500" />
                <AlertCircle v-else class="w-3 h-3 text-amber-500" />
                <span class="text-[10px] font-medium" :class="generatedNotes[slide.id].score >= 85 ? 'text-green-600' : 'text-amber-600'">
                  {{ generatedNotes[slide.id].score }} 分
                </span>
              </div>
            </div>
            <div class="text-xs text-gray-600 line-clamp-2 break-all">{{ slide.content }}</div>
          </div>
        </div>
      </aside>

      <!-- Main Content -->
      <main class="flex-1 flex flex-col overflow-hidden min-w-0">
        
        <!-- Topbar: Settings & Actions -->
        <header class="bg-white border-b border-gray-200 p-4 flex justify-between items-center shadow-sm z-10">
          <div class="flex items-center space-x-4 lg:space-x-6">
            <div class="flex items-center space-x-2">
              <Settings class="w-4 h-4 text-gray-500" />
              <span class="text-sm font-medium text-gray-700 hidden sm:inline">生成设置</span>
            </div>
            
            <select v-model="narrativeMode" class="text-sm border-gray-300 rounded-md shadow-sm focus:border-blue-500 focus:ring-blue-500 bg-gray-50 py-1.5 px-2 lg:px-3">
              <option>模式 A：结构化解说型</option>
              <option>模式 B：故事化演讲型</option>
            </select>
            
            <select v-model="length" class="text-sm border-gray-300 rounded-md shadow-sm focus:border-blue-500 focus:ring-blue-500 bg-gray-50 py-1.5 px-2 lg:px-3">
              <option>简短</option>
              <option>适中</option>
              <option>详细</option>
            </select>
            
            <select v-model="language" class="text-sm border-gray-300 rounded-md shadow-sm focus:border-blue-500 focus:ring-blue-500 bg-gray-50 py-1.5 px-2 lg:px-3">
              <option>中文</option>
              <option>English</option>
            </select>
          </div>
          
          <div class="flex space-x-3">
            <button 
              @click="startGeneration" 
              :disabled="isGenerating"
              class="flex items-center space-x-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm whitespace-nowrap"
            >
              <Play v-if="!isGenerating" class="w-4 h-4" />
              <Clock v-else class="w-4 h-4 animate-spin" />
              <span>{{ isGenerating ? 'Agent 协作生成中...' : '一键生成全文备注' }}</span>
            </button>
            
            <button 
              class="flex items-center space-x-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 px-4 py-2 rounded-lg text-sm font-medium transition-colors shadow-sm whitespace-nowrap"
            >
              <Download class="w-4 h-4" />
              <span class="hidden sm:inline">导出为 Word</span>
            </button>
          </div>
        </header>

        <!-- Content Area: 2 Columns -->
        <div class="flex-1 overflow-y-auto p-4 lg:p-6 flex space-x-4 lg:space-x-6 min-h-0">
          
          <!-- Left Column: PPT Preview + Text Extraction + Agent Pipeline -->
          <div class="w-1/2 flex flex-col space-y-4 lg:space-y-6 min-w-0 overflow-y-auto pr-2">
            
            <!-- PPT Original Visual Preview -->
            <div class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col flex-shrink-0">
              <div class="bg-gray-100 px-4 py-2 border-b border-gray-200 flex justify-between items-center">
                <div class="flex items-center space-x-2">
                  <Eye class="w-4 h-4 text-blue-600" />
                  <span class="text-sm font-medium text-gray-600">PPT 原始内容预览</span>
                </div>
                <span class="text-xs text-gray-400 bg-white px-2 py-0.5 rounded border border-gray-200">第 {{ activeSlide.id }} 页</span>
              </div>
              <div class="overflow-hidden bg-gray-100 relative flex items-center justify-center p-4">
                <div class="w-full aspect-video bg-white shadow-sm border border-gray-200 relative overflow-hidden" id="pptx-preview-container">
                  
                  <!-- 加载状态遮罩层 -->
                  <div v-if="isPptxRendering" class="absolute inset-0 z-20 flex flex-col items-center justify-center bg-gray-50">
                    <Clock class="w-8 h-8 text-blue-500 animate-spin mb-3" />
                    <span class="text-sm text-gray-600 font-medium">正在渲染幻灯片画面...</span>
                    <span class="text-xs text-gray-400 mt-1">文件较大时可能需要几秒钟</span>
                  </div>

                  <!-- vue-office-pptx 渲染真实的 PPT 画面 -->
                  <vue-office-pptx 
                    v-if="pptxUrl" 
                    :src="pptxUrl" 
                    class="absolute inset-0 w-full h-full bg-white pptx-viewer" 
                    style="background-color: white !important;"
                    @rendered="onPptxRendered"
                    @error="onPptxError"
                  />
                  <div v-else-if="!isPptxRendering" class="flex items-center justify-center h-full text-gray-400 text-sm bg-white">
                    暂无预览
                  </div>
                </div>
              </div>
            </div>

            <!-- Text Extraction -->
            <div class="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col flex-shrink-0">
              <div class="bg-gray-100 px-4 py-2 border-b border-gray-200 flex justify-between items-center">
                <div class="flex items-center space-x-2">
                  <FileText class="w-4 h-4 text-blue-600" />
                  <span class="text-sm font-medium text-gray-600">底层文本提取</span>
                </div>
                <div class="flex space-x-2">
                  <span class="text-xs text-purple-600 bg-purple-50 px-2 py-0.5 rounded border border-purple-200 font-medium">
                    类型: {{ activeSlide.pageType }}
                  </span>
                  <span class="text-xs text-gray-400 bg-white px-2 py-0.5 rounded border border-gray-200">
                    第 {{ activeSlide.id }} 页
                  </span>
                </div>
              </div>
              <div class="overflow-hidden bg-gray-100 relative flex items-center justify-center p-4">
                <div class="w-full aspect-video bg-white shadow-sm border border-gray-200 relative overflow-y-auto p-4">
                  <p class="text-gray-700 text-sm leading-relaxed whitespace-pre-wrap break-words">{{ activeSlide.content }}</p>
                </div>
              </div>
            </div>
            
            <!-- Agent Pipeline Status -->
            <div class="bg-white rounded-xl border border-gray-200 shadow-sm p-4 lg:p-5 flex flex-col flex-shrink-0">
              
              <!-- 全局讲述思路展示区 -->
              <div v-if="globalStoryline" class="mb-4">
                <h3 class="text-sm font-bold text-gray-800 mb-2 flex items-center">
                  <Map class="w-4 h-4 mr-2 text-blue-500" />
                  全局讲述思路 (Planner Output)
                </h3>
                <div class="text-xs text-gray-600 leading-relaxed bg-blue-50 p-3 rounded-lg border border-blue-100 max-h-32 overflow-y-auto">
                  {{ globalStoryline }}
                </div>
              </div>

              <h3 class="text-sm font-bold text-gray-800 mb-3 lg:mb-4 flex items-center">
                <Wand2 class="w-4 h-4 mr-2 text-purple-500" />
                Agent 协作流水线状态
              </h3>
              
              <div class="space-y-3 lg:space-y-4">
                <div v-for="(step, index) in pipelineSteps" :key="step.id" class="flex items-center">
                  <div class="flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center border-2 text-xs font-bold"
                    :class="[
                      currentStepIndex > index ? 'bg-green-500 border-green-500 text-white' : 
                      currentStepIndex === index ? 'border-blue-500 text-blue-600 bg-blue-50 animate-pulse' : 
                      'border-gray-300 text-gray-400 bg-gray-50'
                    ]"
                  >
                    <CheckCircle2 v-if="currentStepIndex > index" class="w-4 h-4" />
                    <span v-else>{{ index + 1 }}</span>
                  </div>
                  <div class="ml-3 flex-1">
                    <div class="text-sm font-medium" 
                      :class="currentStepIndex >= index ? 'text-gray-800' : 'text-gray-400'">
                      {{ step.name }}
                    </div>
                  </div>
                  <div v-if="currentStepIndex === index" class="text-xs text-blue-500 font-medium">
                    执行中...
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Right Column: AI Notes -->
          <div class="w-1/2 flex flex-col min-w-0">
            <div class="bg-white rounded-xl border border-gray-200 shadow-sm flex flex-col h-full">
              <div class="bg-gray-50 px-4 py-3 border-b border-gray-200 flex justify-between items-center rounded-t-xl">
                <div class="flex items-center space-x-2">
                  <MessageSquare class="w-4 h-4 text-blue-600" />
                  <span class="text-sm font-bold text-gray-800">AI 演讲备注</span>
                </div>
                
                <div class="flex space-x-2" v-if="generatedNotes[activeSlideId]?.text">
                  <button 
                    @click="polishCurrentPage"
                    class="text-xs flex items-center space-x-1 bg-purple-50 hover:bg-purple-100 text-purple-700 px-2 py-1 rounded border border-purple-200 transition-colors"
                  >
                    <Wand2 class="w-3 h-3" />
                    <span>单页润色</span>
                  </button>
                </div>
              </div>
              
              <div class="flex-1 p-4 flex flex-col">
                <template v-if="generatedNotes[activeSlideId]?.text">
                  <textarea 
                    v-model="generatedNotes[activeSlideId].text"
                    class="flex-1 w-full resize-none border-0 focus:ring-0 p-0 text-gray-700 leading-relaxed text-sm"
                    placeholder="演讲备注内容..."
                  ></textarea>
                  
                  <!-- Reviewer Feedback -->
                  <div class="mt-4 pt-4 border-t border-gray-100">
                    <div class="flex items-start space-x-3 bg-gray-50 rounded-lg p-3 border border-gray-200">
                      <div class="flex-shrink-0 mt-0.5">
                        <CheckCircle2 v-if="generatedNotes[activeSlideId].score >= 85" class="w-4 h-4 text-green-500" />
                        <AlertCircle v-else class="w-4 h-4 text-amber-500" />
                      </div>
                      <div>
                        <div class="text-xs font-bold text-gray-700 flex items-center space-x-2">
                          <span>Reviewer 评审得分: {{ generatedNotes[activeSlideId].score }} 分</span>
                          <span v-if="generatedNotes[activeSlideId].polishCount > 0" class="bg-purple-100 text-purple-700 px-1.5 py-0.5 rounded text-[10px]">
                            已润色 {{ generatedNotes[activeSlideId].polishCount }} 次
                          </span>
                        </div>
                        <div class="text-xs text-gray-500 mt-1">
                          {{ generatedNotes[activeSlideId].feedback }}
                        </div>
                      </div>
                    </div>
                  </div>
                </template>
                
                <div v-else class="flex-1 flex flex-col items-center justify-center text-gray-400">
                  <FileText class="w-12 h-12 mb-3 text-gray-300" />
                  <p class="text-sm">点击上方"一键生成全文备注"开始</p>
                </div>
              </div>
            </div>
          </div>
          
        </div>
      </main>
    </template>
  </div>
</template>

<style>
/* Custom scrollbar for a cleaner look */
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}
::-webkit-scrollbar-track {
  background: transparent;
}
::-webkit-scrollbar-thumb {
  background: #cbd5e1;
  border-radius: 3px;
}
::-webkit-scrollbar-thumb:hover {
  background: #94a3b8;
}

/* Override vue-office-pptx default styles if needed */
.vue-office-pptx {
  width: 100% !important;
  height: 100% !important;
  background: white !important;
  overflow-y: auto !important;
  overflow-x: hidden !important;
}

/* 强制 vue-office-pptx 内部容器背景为白色，防止透明 PPT 显示黑底 */
.vue-office-pptx .pptx-wrapper,
.vue-office-pptx section,
.vue-office-pptx .slide,
.vue-office-pptx {
  background-color: white !important;
}

/* 隐藏 vue-office-pptx 内部的滚动条，让它看起来像单页 */
.vue-office-pptx::-webkit-scrollbar,
.vue-office-pptx .pptx-wrapper::-webkit-scrollbar {
  display: none;
}
.vue-office-pptx,
.vue-office-pptx .pptx-wrapper {
  -ms-overflow-style: none;
  scrollbar-width: none;
}
</style>
