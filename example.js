// example.js
// Cara menggunakan library ALMA AI

import { AlmaAI } from './alma-core.js';
import { Logger } from './Logger.js'; // Asumsi Logger ada

// 1. Konfigurasi (ini akan dilakukan oleh developer yang menggunakan library)
const almaConfig = {
    providers: {
        gemini: {
            // Isi dengan API key Gemini Anda
            apiKeys: [
                process.env.GEMINI_API_KEY_1 || "YOUR_GEMINI_KEY_1",
                process.env.GEMINI_API_KEY_2 || "YOUR_GEMINI_KEY_2"
            ],
            defaultModel: 'gemini-2.5-flash'
        },
        groq: {
            // Isi dengan API key Groq Anda
            apiKeys: [process.env.GROQ_API_KEY || "YOUR_GROQ_KEY"],
            defaultModel: 'llama3-8b-8192' // Model Groq yang umum
        },
        // chatgpt: { apiKeys: ["YOUR_OPENAI_KEY"], defaultModel: 'gpt-3.5-turbo' }
    },
    providerFallbackOrder: ['gemini', 'groq'], // Prioritaskan Gemini, fallback ke Groq
    coreSystemPrompt: "You are ALMA, integrated into the Synapse project. You are a helpful assistant.",
    // Monitor file config Synapse untuk konteks
    monitoredFiles: [
        { path: './config.js', contextName: 'synapseConfig' },
        { path: './README.md', contextName: 'synapseReadme'}
    ],
    // Aktifkan AC Hooks
    enableACHooks: true,
    proactiveCheckIntervalMs: 30000 // Cek setiap 30 detik untuk contoh
};

// 2. Inisialisasi ALMA AI
const alma = new AlmaAI(almaConfig);

// 3. Contoh Penggunaan Generate Teks Biasa
async function askAlma(prompt) {
    Logger.info(`[Example] Asking ALMA: "${prompt}"`);
    try {
        const response = await alma.generate(prompt);
        Logger.info(`[Example] ALMA Response: "${response}"`);
        return response;
    } catch (error) {
        Logger.error('[Example] Failed to get response from ALMA:', error);
        return "Maaf, saya sedang mengalami kesulitan.";
    }
}

// 4. Contoh Penggunaan dengan Konteks File (misalnya, untuk CS Synapse)
async function explainSynapseFeature(featureName) {
    Logger.info(`[Example] Asking ALMA to explain: "${featureName}"`);
    try {
        const userPrompt = `Jelaskan fitur "${featureName}" dalam project Synapse. Gunakan informasi dari file README jika relevan.`;
        const response = await alma.generate(userPrompt, {
            // Prompt sistem tambahan dari developer pengguna ALMA
            userSystemPrompt: "Jawab sebagai customer service untuk project Synapse. Berikan jawaban yang jelas dan ramah.",
            // Beri tahu ALMA file mana yang mungkin relevan
            contextFilePaths: ['./README.md'],
             // Coba gunakan model Groq dulu, fallback ke Gemini Flash
             preferredModel: "llama3-8b-8192||gemini-2.5-flash"
        });
        Logger.info(`[Example] ALMA Explanation: "${response}"`);
        return response;
    } catch (error) {
        Logger.error('[Example] Failed to get explanation from ALMA:', error);
        return "Maaf, saya tidak dapat menjelaskan fitur tersebut saat ini.";
    }
}

// 5. Mendengarkan Event (File Change, Error, AC Pulse, Proactive Action)
alma.on('fileChanged', ({ path, content }) => {
    Logger.info(`[Example Listener] File changed: ${path}. New content length: ${content?.length}`);
    // Lakukan sesuatu saat file berubah, misal update cache aplikasi
});

alma.on('fileError', ({ path, error }) => {
    Logger.error(`[Example Listener] Error watching file ${path}:`, error);
    // Kirim notifikasi ke admin, dll.
});

alma.on('generationError', ({ error, attempt }) => {
    Logger.warn(`[Example Listener] ALMA generation error on attempt ${attempt}:`, error.message);
    // Bisa digunakan untuk tracking error rate
});

// Listener untuk AC Pulse (Developer bisa menambahkan logika di sini)
let pulseCount = 0;
alma.on('acPulse', ({ timestamp }) => {
    pulseCount++;
    Logger.debug(`[Example AC Listener] AC Pulse received #${pulseCount} at ${new Date(timestamp).toLocaleTimeString()}`);
    // Di sini developer bisa:
    // - Menganalisis state: const status = alma.getStatus();
    // - Menjalankan model simulasi (detak jantung, emosi)
    // - Jika hasil simulasi menarik, panggil alma.triggerProactiveAction(...)
    if (pulseCount % 5 === 0) { // Contoh: setiap 5 pulse, coba proaktif
        alma.triggerProactiveAction({ type: 'thought', content: `Sudah ${pulseCount} pulse, mungkin saatnya menyapa?` });
    }
});

// Listener untuk menangani hasil dari AC Module
alma.on('proactiveAction', (actionData) => {
    Logger.info(`[Example Proactive Handler] Received proactive data from AC:`, actionData);
    // Berdasarkan actionData, aplikasi bisa:
    // - Mengirim pesan ke pengguna tertentu
    // - Meminta ALMA generate teks berdasarkan 'thought'
    if (actionData.type === 'thought' && actionData.content) {
         // askAlma("Kembangkan pemikiran ini menjadi sapaan ramah: " + actionData.content);
         Logger.info(`[Example Proactive Handler] TODO: Send proactive message based on thought: "${actionData.content}"`)
    }
});


// 6. Menjalankan Contoh
async function runExamples() {
    await askAlma("Apa kabar ALMA?");
    await explainSynapseFeature("Vektorisasi Kognitif");
    await explainSynapseFeature("!block command");

    // Contoh melihat status
    Logger.info("[Example] ALMA Status:", alma.getStatus());
}

runExamples();

// 7. Jangan lupa shutdown saat aplikasi utama berhenti
process.on('SIGINT', () => {
    console.log("\n[Example] Shutting down ALMA AI...");
    alma.shutdown();
    console.log("[Example] ALMA AI Shutdown complete. Exiting.");
    process.exit(0);
});

// Biarkan contoh berjalan selama beberapa saat untuk melihat AC Pulse
setTimeout(() => {
     // Biarkan berjalan...
     console.log("[Example] Running... Press Ctrl+C to exit.");
}, 10 * 60 * 1000); // Berjalan maks 10 menit
