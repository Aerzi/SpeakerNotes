import JSZip from 'jszip';

/**
 * 解析 PPTX 文件并提取每一页的文本内容
 * @param {File} file - 用户上传的 PPTX 文件
 * @returns {Promise<Array>} - 返回包含幻灯片信息的数组
 */
export async function extractTextFromPPTX(file) {
  const zip = new JSZip();
  const loadedZip = await zip.loadAsync(file);
  
  // 查找所有的 slide xml 文件
  // PPTX 的幻灯片内容通常存放在 ppt/slides/slide1.xml, ppt/slides/slide2.xml 等
  const slideFiles = Object.keys(loadedZip.files).filter(name => 
    name.match(/^ppt\/slides\/slide\d+\.xml$/)
  );
  
  // 按文件名中的数字进行排序，确保幻灯片顺序正确
  slideFiles.sort((a, b) => {
    const numA = parseInt(a.match(/\d+/)[0], 10);
    const numB = parseInt(b.match(/\d+/)[0], 10);
    return numA - numB;
  });

  const slidesData = [];

  for (let i = 0; i < slideFiles.length; i++) {
    const fileName = slideFiles[i];
    const content = await loadedZip.file(fileName).async('string');
    
    // 提取 <a:t> 标签中的文本 (PPTX 中存放文本的 XML 标签)
    const textMatches = content.match(/<a:t.*?>([\s\S]*?)<\/a:t>/g);
    let slideText = '';
    
    if (textMatches) {
      slideText = textMatches.map(t => {
        // 移除 XML 标签，保留纯文本
        let text = t.replace(/<[^>]+>/g, '');
        // 简单处理常见的 XML 实体转义
        text = text.replace(/&amp;/g, '&')
                   .replace(/&lt;/g, '<')
                   .replace(/&gt;/g, '>')
                   .replace(/&quot;/g, '"')
                   .replace(/&apos;/g, "'");
        return text;
      }).join('');
    }
    
    slidesData.push({
      id: i + 1,
      title: `第 ${i + 1} 页`,
      content: slideText.trim() || '(当前页无提取到文本内容，可能是纯图片或图表)'
    });
  }

  return slidesData;
}
