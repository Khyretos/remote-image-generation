// Wan 2.2 TI2V-5B graph, ported from Services/ai/gpu-share/studio-gen.py by the local Coder
// (Claude removed an invented output-folder block that redeclared __dirname).
const WAN_NEG = "vivid colours, overexposed, static, blurry details, subtitles, text, watermark, worst quality, low quality, jpeg artifacts, ugly, deformed, extra fingers, bad hands, bad face, still picture, cluttered background, three legs, walking backwards";

function buildVideo({ prompt, seed, seconds = 3, width = 1280, height = 704, start = null, steps = 20 }) {
    // Validation
    if (seconds < 1 || seconds > 5) {
        throw new Error(`Seconds must be between 1 and 5, got ${seconds}`);
    }
    if (width % 32 !== 0 || width < 256 || width > 1280) {
        throw new Error(`Width must be a multiple of 32 between 256 and 1280, got ${width}`);
    }
    if (height % 32 !== 0 || height < 256 || height > 1280) {
        throw new Error(`Height must be a multiple of 32 between 256 and 1280, got ${height}`);
    }

    // Calculate frames: int(seconds * 24) // 4 * 4 + 1
    const frames = Math.floor(Math.floor(seconds * 24) / 4) * 4 + 1;

    // Generate timestamp: YYYYMMDD-HHMMSS (local time, padded to 2 digits)
    const now = new Date();
    const timestampStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

    const g = {
        // Q8 GGUF (5.4 GB): the fp16 file (10 GB) spilled to RAM on a 16 GB card
        "1": { "class_type": "UnetLoaderGGUF", "inputs": { "unet_name": "Wan2.2-TI2V-5B-Q8_0.gguf" } },
        "2": { "class_type": "CLIPLoader", "inputs": { "clip_name": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "type": "wan", "device": "cpu" } },
        "3": { "class_type": "VAELoader", "inputs": { "vae_name": "wan2.2_vae.safetensors" } },
        "4": { "class_type": "ModelSamplingSD3", "inputs": { "model": ["1", 0], "shift": 8.0 } },
        "5": { "class_type": "CLIPTextEncode", "inputs": { "clip": ["2", 0], "text": prompt } },
        "6": { "class_type": "CLIPTextEncode", "inputs": { "clip": ["2", 0], "text": WAN_NEG } },
        "7": { "class_type": "Wan22ImageToVideoLatent", "inputs": { "vae": ["3", 0], "width": width, "height": height,
              "length": frames, "batch_size": 1 } },
        "8": { "class_type": "KSampler", "inputs": { "model": ["4", 0], "positive": ["5", 0], "negative": ["6", 0],
              "latent_image": ["7", 0], "seed": seed, "steps": steps, "cfg": 5.0, "sampler_name": "euler",
              "scheduler": "simple", "denoise": 1.0 } },
        // Small tiles: the Wan 2.2 VAE needs 9 GB for a plain 1280x704x73 decode, and tiles of 512 x 32
        // frames still ran out next to the 5B model on 16 GB.
        // Text encoder on the CPU and euler + temporal 32/8 (STU-V1): with the encoder on the 16 GB card the
        // clip ran out of memory or turned to noise after frame 1; uni_pc and temporal 16/4 drifted and flickered.
        "9": { "class_type": "VAEDecodeTiled", "inputs": { "samples": ["8", 0], "vae": ["3", 0], "tile_size": 256,
              "overlap": 32, "temporal_size": 32, "temporal_overlap": 8 } },
        "10": { "class_type": "CreateVideo", "inputs": { "images": ["9", 0], "fps": 24.0 } },
        "20": { "class_type": "SaveVideo", "inputs": { "video": ["10", 0], "format": "mp4", "format.codec": "h264",
               "filename_prefix": `video/${timestampStr}-video` } },
    };

    if (start) {
        g["11"] = { "class_type": "LoadImage", "inputs": { "image": start } };
        g["7"]["inputs"]["start_image"] = ["11", 0];
    }

    return g;
}

module.exports = {
    WAN_NEG,
    buildVideo
};
