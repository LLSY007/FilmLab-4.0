import {buildBridgeDocument} from '../bridge/exportBridge'
const doc=buildBridgeDocument({
  name:'FilmLab',commit:'local',items:[],cameraId:'cam_main',
  sampling:{durationSeconds:1,sampleAt:t=>({camera:{
    position:{x:0,y:1,z:5-t},target:{x:0,y:1,z:0},fov:45
  }})}
})
console.log(JSON.stringify(doc))
