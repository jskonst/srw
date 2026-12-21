// @ts-nocheck -- upstream WebEyeTrack uses non-strict TS. See LICENSE and UPSTREAM.md.
import * as tf from '@tensorflow/tfjs';

// References
// https://js.tensorflow.org/api/latest/#class:LayersModel

export default class BlazeGaze {
    // private model: tf.GraphModel | null = null;
    private model: tf.LayersModel | null = null;  // Use LayersModel for tf.loadLayersModel

    constructor(private assetBase: string) {
        // Optionally trigger model load in constructor
    }

    async loadModel(onPhase?: (phase: string)=>void): Promise<number> {
        const path = new URL("model/model.json", this.assetBase).href;
        try {
            // Load model from local directory (adjust path if needed)
            this.model = await tf.loadLayersModel(path);
            console.log('✅ BlazeGaze model loaded successfully');
        } catch (error) {
            console.error('❌ Error loading BlazeGaze model from path:', path);
            console.error(error);
            throw error;
        }
        
        // Freeze the ``cnn_model`` layers but keep the gaze_MLP trainable
        this.model.getLayer('cnn_encoder').trainable = false;
        // Execute a real zero-input CNN inference before reporting readiness.
        onPhase?.("warmup");
        const start=performance.now();
        const finite = tf.tidy(() => Array.from(this.predict(tf.zeros([1,128,512,3]), tf.zeros([1,3]), tf.tensor2d([[0,0,60]])).dataSync()).every(Number.isFinite));
        if (!finite) throw new Error('BlazeGaze warmup produced an invalid result');
        return Math.round(performance.now()-start);
    }

    dispose(){this.model?.dispose();this.model=null;}

    predict(image: tf.Tensor, head_vector: tf.Tensor, face_origin_3d: tf.Tensor): tf.Tensor {
        if (!this.model) {
            throw new Error('Model not loaded. Call loadModel() first.');
        }

        const inputList: tf.Tensor[] = [image, head_vector, face_origin_3d];

        // Run inference
        const output = this.model.predict(inputList) as tf.Tensor | tf.Tensor[];  // GraphModel always returns Tensor or Tensor[]

        if (Array.isArray(output)) {
            return output[0];  // Return the first tensor if multiple
        }

        return output;
    }
}
