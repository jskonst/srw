// @ts-nocheck -- upstream WebEyeTrack uses non-strict TS. See LICENSE and UPSTREAM.md.
import { FaceLandmarker, FilesetResolver, DrawingUtils, FaceLandmarkerResult } from "@mediapipe/tasks-vision";

// References
// https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker/web_js#video
export default class FaceLandmarkerClient {
  private faceLandmarker: any;

  constructor(private assetBase: string) {
  }

  async initialize() {
    const filesetResolver = await FilesetResolver.forVisionTasks(
      new URL("wasm/",this.assetBase).href.replace(/\/$/, "")
    );
    this.faceLandmarker = await FaceLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath: new URL("face_landmarker.task",this.assetBase).href,
        delegate: "CPU",
      },
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      runningMode: "VIDEO",
      numFaces: 1,
    });
    // Creating the graph alone can succeed when a browser's GL context is
    // unusable (observed headless Firefox). Verify actual detector execution
    // on a blank synthetic image before asking permission or reporting ready.
    const preflight=this.faceLandmarker.detectForVideo(new ImageData(64,64),0);
    if(!preflight||!Array.isArray(preflight.faceLandmarks))throw new Error('Face detector preflight failed');
  }

  async processFrame(frame: ImageData,timestamp:number): Promise<FaceLandmarkerResult | null> {
    if (!this.faceLandmarker) {
      console.error("FaceLandmarker is not loaded yet.");
      return null;
    }

    let result: FaceLandmarkerResult;
    result = await this.faceLandmarker.detectForVideo(frame,Math.max(1,timestamp));
    return result;
  }
}
