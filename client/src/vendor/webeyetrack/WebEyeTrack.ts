// @ts-nocheck -- upstream WebEyeTrack uses non-strict TS. See LICENSE and UPSTREAM.md.
import { FaceLandmarkerResult, NormalizedLandmark, Matrix as MediaPipeMatrix } from "@mediapipe/tasks-vision";
import * as tf from '@tensorflow/tfjs';
import { Matrix } from 'ml-matrix';

import { Point, GazeResult } from "./types";
import BlazeGaze from "./BlazeGaze";
import FaceLandmarkerClient from "./FaceLandmarkerClient";
import { 
  computeFaceOrigin3D, 
  createIntrinsicsMatrix, 
  createPerspectiveMatrix, 
  translateMatrix, 
  faceReconstruction, 
  estimateFaceWidth, 
  getHeadVector, 
  obtainEyePatch, 
  computeAffineMatrixML,
  applyAffineMatrix
} from "./utils/mathUtils";
import { EyeOpeningGate, eyeRatio } from "../../gaze/eyeOpening";
import { KalmanFilter2D } from "./utils/filter";

// Reference
// https://mediapipe-studio.webapps.google.com/demo/face_landmarker

export default class WebEyeTrack {
  
  // Instance variables
  private blazeGaze: BlazeGaze;
  private faceLandmarkerClient: FaceLandmarkerClient;
  private faceWidthComputed: boolean = false;
  private faceWidthCm: number = -1;
  private perspectiveMatrixSet: boolean = false;
  private perspectiveMatrix: Matrix = new Matrix(4, 4);
  private intrinsicsMatrixSet: boolean = false;
  private frameSize="";
  private intrinsicsMatrix: Matrix = new Matrix(3, 3);
  private previousFaceZ = 60;
  private kalmanFilter: KalmanFilter2D;
  private openingGate = new EyeOpeningGate();
  beginEyeSetup(){this.openingGate.begin();this.kalmanFilter=new KalmanFilter2D();}

  // Public variables
  public loaded: boolean = false;
  constructor(assetBase: string) {
    this.blazeGaze = new BlazeGaze(assetBase);
    this.faceLandmarkerClient = new FaceLandmarkerClient(assetBase);
    this.kalmanFilter = new KalmanFilter2D();
  }

  async initialize(onPhase?: (phase: string)=>void): Promise<{warmupMs:number;fallback:boolean}> {
    onPhase?.("wasm");
    await this.faceLandmarkerClient.initialize();
    onPhase?.("cnn");
    let warmupMs:number;
    let fallback=false;
    try{warmupMs=await this.blazeGaze.loadModel(onPhase);}
    catch(error){
      if(tf.getBackend()!=="wasm")throw error;
      this.blazeGaze.dispose();
      await tf.setBackend("cpu");await tf.ready();
      fallback=true;onPhase?.("cnn");
      warmupMs=await this.blazeGaze.loadModel(onPhase);
    }
    this.loaded = true;
    return {warmupMs,fallback};
  }

  computeFaceOrigin3D(frame: ImageData, normFaceLandmarks: Point[], faceLandmarks: Point[], faceRT: Matrix): number[] {

    // Estimate the face width in centimeters if not set
    if (this.faceWidthComputed === false) {
      this.faceWidthCm = estimateFaceWidth(faceLandmarks);
      this.faceWidthComputed = true;
    }

    // Perform 3D face reconstruction and determine the pose in 3d cm space
    const [metricTransform, metricFace] = faceReconstruction(
      this.perspectiveMatrix,
      normFaceLandmarks as [number, number][],
      faceRT,
      this.intrinsicsMatrix,
      this.faceWidthCm,
      frame.width,
      frame.height,
      this.previousFaceZ
    );

    // Lastly, compute the gaze origins in 3D space using the metric face
    const faceOrigin3D = computeFaceOrigin3D(
      metricFace
    );

    // return faceOrigin3D;
    return faceOrigin3D;
  }

  prepareInput(frame: ImageData, result: FaceLandmarkerResult):  [ImageData, number[], number[]] {

    // Get the dimensions of the video frame
    const width = frame.width;
    const height = frame.height;

    if(this.frameSize!==width+"x"+height){this.frameSize=width+"x"+height;this.perspectiveMatrixSet=false;this.intrinsicsMatrixSet=false;this.faceWidthComputed=false;}
    // If perspective matrix is not set, initialize it
    if (!this.perspectiveMatrixSet) {
      const aspectRatio = width / height;
      this.perspectiveMatrix = createPerspectiveMatrix(aspectRatio);
      this.perspectiveMatrixSet = true;
    }

    // If intrinsics matrix is not set, initialize it
    if (!this.intrinsicsMatrixSet) {
      this.intrinsicsMatrix = createIntrinsicsMatrix(width, height);
      this.intrinsicsMatrixSet = true;
    }

    // Convert the normalized landmarks to non-normalized coordinates
    const landmarks = result.faceLandmarks[0];
    const landmarks2d: Point[] = landmarks.map((landmark: NormalizedLandmark) => {
      return [
        Math.floor(landmark.x * width),
        Math.floor(landmark.y * height),
      ];
    });

    // Convert from MediaPipeMatrix to ml-matrix Matrix
    const faceRT = translateMatrix(result.facialTransformationMatrixes[0]);

    // First, extract the eye patch
    const eyePatch = obtainEyePatch(
      frame,
      landmarks2d,
    );

    // Second, compute the face origin in 3D space
    const face_origin_3d = this.computeFaceOrigin3D(
      frame,
      landmarks.map((l: NormalizedLandmark) => [l.x, l.y]),
      landmarks2d,
      faceRT
    )

    // Third, compute the head vector
    const head_vector = getHeadVector(
      faceRT
    );

    return [
      eyePatch,
      head_vector,
      face_origin_3d
    ];
  }

  async step(frame: ImageData, timestamp: number): Promise<GazeResult> {
    const tic1 = performance.now();
    let result = await this.faceLandmarkerClient.processFrame(frame,timestamp) as FaceLandmarkerResult | null;
    const tic2 = performance.now();
    // result = null; // For testing purposes, we can set result to null to simulate no face detected
    const landmarks=result?.faceLandmarks?.[0]??[];
    const categories=result?.faceBlendshapes?.[0]?.categories??[];
    const blink=(name)=>categories.find(c=>c.categoryName===name)?.score??null;
    const wasReady=this.openingGate.ready;
    const eyeDebug=this.openingGate.update({left:eyeRatio(landmarks,"left",frame.width,frame.height),right:eyeRatio(landmarks,"right",frame.width,frame.height),leftBlink:blink("eyeBlinkLeft"),rightBlink:blink("eyeBlinkRight")},timestamp);
    if (!landmarks.length || eyeDebug.status!=="open" || !wasReady) {
      this.kalmanFilter=new KalmanFilter2D();
      return {
        facialLandmarks: landmarks,
        eyeDebug,
        faceRt: {rows: 0, columns: 0, data: []}, // Placeholder for face transformation matrix
        faceBlendshapes: [],
        eyePatch: new ImageData(1, 1), // Placeholder for eye patch
        headVector: [0, 0, 0], // Placeholder for head vector
        faceOrigin3D: [0, 0, 0], // Placeholder for face
        metric_transform: {rows: 3, columns: 3, data: [1, 0, 0, 1, 0, 0, 1, 0, 0]}, // Placeholder for metric transform
        gazeState: 'closed', // Default to closed state if no landmarks
        normPog: [0, 0], // Placeholder for normalized point of gaze
        durations: {
          faceLandmarker: tic2 - tic1,
          prepareInput: 0,
          blazeGaze: 0,
          kalmanFilter: 0,
          total: performance.now()-tic1
        },
        timestamp: timestamp // Include the timestamp
      };
    }

    // Perform preprocessing to obtain the eye patch, head_vector, and face_origin_3d
    const [eyePatch, headVector, faceOrigin3D] = this.prepareInput(frame, result);
    const tic3 = performance.now();

    const gaze_state = "open";

    const [predNormPog, tic4] = tf.tidy(() => {

      // Perform the gaze estimation via BlazeGaze Model (tensorflow.js)
      const inputTensor = tf.browser.fromPixels(eyePatch).toFloat().expandDims(0);

      // Divide the inputTensor by 255 to normalize pixel values
      const normalizedInputTensor = inputTensor.div(tf.scalar(255.0));
      const headVectorTensor = tf.tensor2d(headVector, [1, 3]);
      const faceOriginTensor = tf.tensor2d(faceOrigin3D, [1, 3]);
      let outputTensor = this.blazeGaze.predict(normalizedInputTensor, headVectorTensor, faceOriginTensor);
      tf.dispose([inputTensor, normalizedInputTensor, headVectorTensor, faceOriginTensor]);
      const tic4 = performance.now();

      // Extract the 2D gaze point data from the output tensor
      if (!outputTensor || outputTensor.shape.length === 0) {
        throw new Error("BlazeGaze model did not return valid output");
      }
      return [outputTensor, tic4];
    });

    const normPog = predNormPog.arraySync() as number[][];
    tf.dispose(predNormPog);

    // Apply Kalman filter to smooth the gaze point
    const finite=normPog[0]?.length===2&&normPog[0].every(Number.isFinite);
    const kalmanOutput=finite?this.kalmanFilter.step(normPog[0]):[];
    if(!finite)this.kalmanFilter=new KalmanFilter2D();
    const tic5 = performance.now();

    // Do not clamp out-of-viewport predictions: SRW rejects them for dwell/validation.

    // Log the timings
    const durations = {
      faceLandmarker: tic2 - tic1,
      prepareInput: tic3 - tic2,
      blazeGaze: tic4 - tic3,
      kalmanFilter: tic5 - tic4,
      total: tic5 - tic1
    };

    // Return GazeResult
    let gaze_result: GazeResult = {
      facialLandmarks: result.faceLandmarks[0],
      eyeDebug,
      faceRt: result.facialTransformationMatrixes[0],
      faceBlendshapes: result.faceBlendshapes,
      eyePatch: eyePatch,
      headVector: headVector,
      faceOrigin3D: faceOrigin3D,
      metric_transform: {rows: 3, columns: 3, data: [1, 0, 0, 1, 0, 0, 1, 0, 0]}, // Placeholder, should be computed
      gazeState: gaze_state,
      normPog: kalmanOutput,
      durations: durations,
      timestamp: timestamp
    };

    // Debug: Printout the tf.Memory
    // console.log(`[WebEyeTrack] tf.Memory: ${JSON.stringify(tf.memory().numTensors)} tensors, ${JSON.stringify(tf.memory().unreliable)} unreliable, ${JSON.stringify(tf.memory().numBytes)} bytes`);

    // Keep only the previous depth estimate, never a face/eye image.
    if (Number.isFinite(faceOrigin3D[2])) this.previousFaceZ = faceOrigin3D[2];
    return gaze_result;
  }
}