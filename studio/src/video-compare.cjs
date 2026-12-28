'use strict'
const dimensions=[
 ['运动自然度','动作、镜头运动是否流畅，节奏是否自然'],
 ['参考一致性','对照你的参考素材核对人物、道具和构图'],
 ['画面稳定性','有无闪烁、变形，跨帧细节能否保持']
]
function choose(files,bit){
 if(files.length!==2)throw Error('请按住 Ctrl 一次选取两个视频。')
 if(files.some(f=>!f.size||!/\.(mp4|m4v|webm|mov|ogv)$/i.test(f.name)||
   f.type&&!/^video\/(mp4|webm|ogg|quicktime|x-m4v)$/i.test(f.type)))throw Error('请使用可播放的本地视频。推荐 MP4 或 WebM。')
 if(['name','size','lastModified'].every(k=>files[0][k]===files[1][k]))throw Error('两个文件无法区分，请换一个视频或先改名。')
 return bit?[files[1],files[0]]:[...files]
}
function report(files,marks,memo){
 if(marks.length!==dimensions.length||marks.some(row=>row.length!==2||row.some(n=>!Number.isInteger(n)||n<1||n>5)))
  throw Error('请为两个视频的每个维度分别打分。')
 return {类型:'淅语 · 单组视频人工盲评',记录时间:new Date().toISOString(),视频A:files[0].name,视频B:files[1].name,
  说明:'各项满分 5 分。差值为 A 减 B，仅代表本次观察。',
  评分:dimensions.map(([name],i)=>({维度:name,A:marks[i][0],B:marks[i][1],差值:marks[i][0]-marks[i][1]})),
  备注:memo.trim()}
}
module.exports={dimensions,choose,report}
