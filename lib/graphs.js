const CHECKPOINT = "novaAnimeXL_ilV170.safetensors";
const QUALITY = "masterpiece, best quality, amazing quality, very aesthetic, absurdres, newest";
const NEGATIVE = "worst quality, bad quality, low quality, lowres, blurry, jpeg artifacts, watermark, signature, text, logo, bad anatomy, bad hands, extra fingers, missing fingers, fused fingers, extra limbs, deformed, disfigured, mutated, cropped head, extra hands, extra arms, malformed hands, vertical lines, streaks, scan lines, lined paper";
const ADULT_ONLY_POS = "adult, mature";
const ADULT_ONLY_NEG = "child, loli, shota, underage, young child, kid, toddler, teen, minor, childlike body";

const PRESETS = {
    oc: { width: 1216, height: 832, loras: [["character_Sheet_XL.safetensors", 0.6], ["ILLUST_STYLE_MarvelRivels_ownwaifu.safetensors", 0.8]], prefix: "character sheet, character design sheet, full body, multiple views, front view, side view, back view, standing, simple background, white background", hands: true },
    portrait: { width: 832, height: 1216, loras: [], prefix: "1person, solo, upper body, looking at viewer, visual novel sprite, simple background", hands: true },
    scene: { width: 1216, height: 832, loras: [], prefix: "visual novel cg, detailed background, cinematic lighting", hands: true },
};

function skinTags(tags) {
    const man = tags.includes("1man") || tags.includes("1boy");
    let out = [...tags];
    if (tags.some(t => t === "brown skin" || t === "dark skin" || t === "tan skin" || t === "dark-skinned")) {
        out.push(man ? "dark-skinned male" : "dark-skinned female");
    }
    return out;
}

function mergeTags(tags, prompt) {
    const parts = {
        hair: ["hair"],
        beard: ["beard", "stubble", "moustache", "mustache", "goatee"],
        eyes: ["eyes"],
        glasses: ["glasses"],
        skin: ["skin"]
    };
    const low = prompt.toLowerCase();
    const said = Object.keys(parts).filter(k => parts[k].some(w => low.includes(w)));
    // Same as merge_tags in studio-gen.py (fixed by Claude: the port skipped skinTags and used Set.some)
    const filtered = skinTags(tags).filter(t => !said.some(k => parts[k].some(w => t.includes(w))));
    return filtered.join(", ").slice(0, 300);
}

function build({ preset, prompt, seed, rating = "general", steps = 28, rescale = 1.5, face = null, faceWeight = 0.85, faceTags = "", negative = "" }) {
    if (!PRESETS.hasOwnProperty(preset)) {
        throw new Error(`Unknown preset: ${preset}`);
    }
    if (!["general", "sensitive", "questionable", "explicit"].includes(rating)) {
        throw new Error(`Invalid rating: ${rating}`);
    }

    const p = PRESETS[preset];
    const pos = [QUALITY, rating, ADULT_ONLY_POS, p.prefix, faceTags, prompt]
        .filter(x => x !== null && x !== "")
        .join(", ");
    
    const negParts = [NEGATIVE, ADULT_ONLY_NEG];
    if (rating === "general") {
        negParts.push("nsfw, nude, explicit");
    }
    if (negative) negParts.push(negative); // STU-N1: the person's own words, after the locked ones
    const neg = negParts.join(", ");

    const g = {
        "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: CHECKPOINT } },
    };
    let model = ["1", 0];
    let clip = ["1", 1];

    for (let i = 0; i < p.loras.length; i++) {
        const [name, w] = p.loras[i];
        const n = `4${i}`;
        g[n] = {
            class_type: "LoraLoader",
            inputs: {
                model,
                clip,
                lora_name: name,
                strength_model: w,
                strength_clip: w
            }
        };
        model = [n, 0];
        clip = [n, 1];
    }

    if (face) {
        g["30"] = { class_type: "LoadImage", inputs: { image: face } };
        g["31"] = {
            class_type: "PrepImageForClipVision",
            inputs: {
                image: ["30", 0],
                interpolation: "LANCZOS",
                crop_position: "center",
                sharpening: 0.0
            }
        };
        g["32"] = {
            class_type: "CLIPVisionLoader",
            inputs: { clip_name: "CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors" }
        };
        g["33"] = {
            class_type: "IPAdapterModelLoader",
            inputs: { ipadapter_file: "ip-adapter-plus-face_sdxl_vit-h.safetensors" }
        };
        g["34"] = {
            class_type: "IPAdapterAdvanced",
            inputs: {
                model,
                ipadapter: ["33", 0],
                image: ["31", 0],
                clip_vision: ["32", 0],
                weight: faceWeight,
                weight_type: "linear",
                combine_embeds: "concat",
                start_at: 0.0,
                end_at: 0.85,
                embeds_scaling: "V only"
            }
        };
        model = ["34", 0];
    }

    g["3"] = { class_type: "CLIPSetLastLayer", inputs: { clip, stop_at_clip_layer: -2 } };
    g["4"] = { class_type: "CLIPTextEncode", inputs: { clip: ["3", 0], text: pos } };
    g["5"] = { class_type: "CLIPTextEncode", inputs: { clip: ["3", 0], text: neg } };
    g["6"] = { class_type: "EmptyLatentImage", inputs: { width: p.width, height: p.height, batch_size: 1 } };

    // Base pass
    g["7"] = {
        class_type: "KSampler",
        inputs: {
            model,
            positive: ["4", 0],
            negative: ["5", 0],
            latent_image: ["6", 0],
            seed,
            steps,
            cfg: 5.5,
            sampler_name: "euler_ancestral",
            scheduler: "normal",
            denoise: 1.0
        }
    };

    // Hires pass
    const hiresSteps = Math.max(12, Math.floor(steps * 2 / 3));
    g["50"] = {
        class_type: "VAEDecodeTiled",
        inputs: {
            samples: ["7", 0],
            vae: ["1", 2],
            tile_size: 512,
            overlap: 64,
            temporal_size: 64,
            temporal_overlap: 8
        }
    };
    g["53"] = {
        class_type: "ImageScaleBy",
        inputs: {
            image: ["50", 0],
            upscale_method: "lanczos",
            scale_by: rescale
        }
    };
    g["8"] = {
        class_type: "VAEEncodeTiled",
        inputs: {
            pixels: ["53", 0],
            vae: ["1", 2],
            tile_size: 512,
            overlap: 64,
            temporal_size: 64,
            temporal_overlap: 8
        }
    };
    g["9"] = {
        class_type: "KSampler",
        inputs: {
            model,
            positive: ["4", 0],
            negative: ["5", 0],
            latent_image: ["8", 0],
            seed: seed + 1,
            steps: hiresSteps,
            cfg: 5.5,
            sampler_name: "euler_ancestral",
            scheduler: "normal",
            denoise: 0.35
        }
    };
    g["10"] = {
        class_type: "VAEDecodeTiled",
        inputs: {
            samples: ["9", 0],
            vae: ["1", 2],
            tile_size: 512,
            overlap: 64,
            temporal_size: 64,
            temporal_overlap: 8
        }
    };
    g["11"] = { class_type: "UltralyticsDetectorProvider", inputs: { model_name: "bbox/face_yolov8m.pt" } };
    g["12"] = { class_type: "SAMLoader", inputs: { model_name: "sam_vit_b_01ec64.pth", device_mode: "AUTO" } };

    const detail = {
        model,
        clip: ["3", 0],
        vae: ["1", 2],
        positive: ["4", 0],
        negative: ["5", 0],
        guide_size: 512,
        guide_size_for: true,
        max_size: 1024,
        steps: 20,
        cfg: 5.5,
        sampler_name: "euler_ancestral",
        scheduler: "normal",
        feather: 5,
        noise_mask: true,
        force_inpaint: true,
        bbox_threshold: 0.5,
        bbox_dilation: 10,
        bbox_crop_factor: 3.0,
        sam_detection_hint: "center-1",
        sam_dilation: 0,
        sam_threshold: 0.93,
        sam_bbox_expansion: 0,
        sam_mask_hint_threshold: 0.7,
        sam_mask_hint_use_negative: "False",
        drop_size: 10,
        wildcard: "",
        cycle: 1,
        sam_model_opt: ["12", 0]
    };

    g["13"] = {
        class_type: "FaceDetailer",
        inputs: { ...detail, image: ["10", 0], bbox_detector: ["11", 0], seed: seed + 2, denoise: 0.4 }
    };

    let last = ["13", 0];
    if (p.hands) {
        g["14"] = { class_type: "UltralyticsDetectorProvider", inputs: { model_name: "bbox/hand_yolov8s.pt" } };
        g["15"] = {
            class_type: "FaceDetailer",
            inputs: { ...detail, image: last, bbox_detector: ["14", 0], seed: seed + 3, denoise: 0.35, bbox_crop_factor: 2.5 }
        };
        last = ["15", 0];
    }

    const now = new Date();
    const year = String(now.getFullYear()).slice(-2);
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hour = String(now.getHours()).padStart(2, '0');
    const minute = String(now.getMinutes()).padStart(2, '0');
    const second = String(now.getSeconds()).padStart(2, '0');
    const stamp = `${year}${month}${day}-${hour}${minute}${second}`;

    g["20"] = {
        class_type: "SaveImage",
        inputs: {
            images: last,
            filename_prefix: `${preset}/${stamp}-${preset}`
        }
    };

    return g;
}

module.exports = {
    QUALITY,
    NEGATIVE,
    ADULT_ONLY_POS,
    ADULT_ONLY_NEG,
    PRESETS,
    skinTags,
    mergeTags,
    build
};
