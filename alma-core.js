// alma-core.js
import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import chokidar from 'chokidar'; // Untuk file watching yang lebih baik
import { AlmaProviders } from './alma-providers.js';
import { AlmaStateManager } from './alma-state.js';
import { Logger } from './Logger.js'; // Asumsi Logger.js dari Synapse ada

/**
 * Konfigurasi default untuk ALMA AI
 */
const DEFAULT_ALMA_CONFIG = {
    providers: {
        gemini: { apiKeys: [], defaultModel: 'gemini-2.5-flash' },
        groq: { apiKeys: [], defaultModel: 'llama3-8b-8192' },
        chatgpt: { apiKeys: [], defaultModel: 'gpt-3.5-turbo' },
    },
    // Urutan fallback provider
    providerFallbackOrder: ['gemini', 'groq', 'chatgpt'],
    // Model fallback: "model1||model2"
    modelFallbackSyntax: '||',
    // Prompt inti (tidak bisa diubah oleh pengguna library)
    coreSystemPrompt: "You are ALMA, a helpful and adaptive AI assistant.",
    // File yang akan dipantau
    monitoredFiles: [], // [{ path: './config.js', contextName: 'synapseConfig' }]
    // Direktori untuk state persisten
    stateDir: './.alma_state',
    // Pengaturan untuk file watcher
    watcherOptions: { persistent: true, ignoreInitial: true },
    // Pengaturan AC Hooks (developer bisa menambahkan listener)
    enableACHooks: false,
    proactiveCheckIntervalMs: 60000, // Default 1 menit jika AC aktif
};

/**
 * Kelas utama ALMA AI
 */
export class AlmaAI extends EventEmitter {
    constructor(userConfig = {}) {
        super();
        // Gabungkan config default dengan config pengguna
        this.config = this._deepMerge(DEFAULT_ALMA_CONFIG, userConfig);
        this.stateManager = new AlmaStateManager(this.config.stateDir);
        this.providers = new AlmaProviders(this.config.providers, this.stateManager);
        this.fileWatcher = null;
        this.monitoredFileContents = {}; // Cache konten file
        this.acTimer = null;

        // Muat state sebelumnya
        this.stateManager.loadState();

        // Inisialisasi file watcher jika ada file yang dimonitor
        if (this.config.monitoredFiles && this.config.monitoredFiles.length > 0) {
            this._initializeFileWatcher();
        }

        // Inisialisasi AC Hooks jika diaktifkan
        if (this.config.enableACHooks) {
            this._initializeACHooks();
        }

        Logger.info('[ALMA AI] Core Initialized.');
    }

    /**
     * Helper untuk deep merge config
     */
    _deepMerge(target, source) {
        for (const key in source) {
            if (source[key] instanceof Object && key in target && target[key] instanceof Object) {
                this._deepMerge(target[key], source[key]);
            } else {
                target[key] = source[key];
            }
        }
        return target;
    }

    /**
     * Inisialisasi pemantau file
     */
    _initializeFileWatcher() {
        const pathsToWatch = this.config.monitoredFiles.map(f => f.path);
        this.fileWatcher = chokidar.watch(pathsToWatch, this.config.watcherOptions);

        // Muat konten awal
        this.config.monitoredFiles.forEach(fileInfo => this._loadFileContent(fileInfo.path));

        this.fileWatcher
            .on('change', path => {
                Logger.info(`[ALMA AI] File changed: ${path}`);
                this._loadFileContent(path);
                this.emit('fileChanged', { path, content: this.monitoredFileContents[path] });
                // Di sini bisa ditambahkan logika self-correction (jika memungkinkan)
            })
            .on('error', error => {
                Logger.error(`[ALMA AI] File watcher error:`, error);
                this.emit('fileError', { path: error.path, error });
                // Di sini bisa ditambahkan logika self-correction (jika memungkinkan)
            });

        Logger.info('[ALMA AI] File Watcher Initialized for paths:', pathsToWatch);
    }

    /**
     * Memuat atau memuat ulang konten file yang dipantau
     */
    _loadFileContent(filePath) {
        try {
            if (fs.existsSync(filePath)) {
                this.monitoredFileContents[filePath] = fs.readFileSync(filePath, 'utf-8');
                Logger.debug(`[ALMA AI] Loaded content for ${filePath}`);
            } else {
                this.monitoredFileContents[filePath] = null; // Tandai jika file tidak ada
                Logger.warn(`[ALMA AI] Monitored file not found: ${filePath}`);
            }
        } catch (error) {
            Logger.error(`[ALMA AI] Failed to read monitored file ${filePath}:`, error);
            this.monitoredFileContents[filePath] = null; // Tandai error
        }
    }

    /**
     * Inisialisasi AC Hooks (Rongga Inti)
     * Developer bisa menambahkan listener ke event 'acPulse'
     * dan memicu logika AC mereka.
     */
    _initializeACHooks() {
        Logger.info('[ALMA AI] AC Hooks Enabled. Emitting "acPulse" event periodically.');
        // Timer sederhana untuk memicu logika AC yang mungkin didaftarkan developer
        this.acTimer = setInterval(() => {
            this.emit('acPulse', { timestamp: Date.now(), currentState: this.stateManager.getState() });
            // Developer bisa listen ke 'acPulse' dan menjalankan logika mereka,
            // seperti analisis state, detak jantung simulasi, dll.
            // Jika logika mereka menghasilkan output/pemikiran, mereka bisa memanggil
            // this.triggerProactiveAction(output);
        }, this.config.proactiveCheckIntervalMs);
    }

    /**
     * Metode untuk dipanggil oleh modul AC eksternal untuk memicu tindakan proaktif.
     * Ini bisa berupa pengiriman pesan, pembaruan state internal, dll.
     * @param {any} actionData - Data atau hasil dari modul AC.
     */
    triggerProactiveAction(actionData) {
        if (!this.config.enableACHooks) return;
        Logger.info('[ALMA AI] Proactive Action Triggered by AC Module:', actionData);
        // Emit event agar aplikasi utama bisa menangani (misalnya mengirim pesan)
        this.emit('proactiveAction', actionData);
    }


    /**
     * Mendapatkan status internal ALMA AI
     */
    getStatus() {
        return {
            state: this.stateManager.getState(),
            config: { // Hanya tampilkan bagian config yang aman/relevan
                providerFallbackOrder: this.config.providerFallbackOrder,
                monitoredFiles: this.config.monitoredFiles.map(f => f.path),
                enableACHooks: this.config.enableACHooks
            },
            // Tambahkan statistik lain jika perlu (total hits, errors, dll.)
        };
    }

    /**
     * Fungsi utama untuk menghasilkan konten
     * @param {string} userPrompt - Prompt dari pengguna akhir.
     * @param {object} options - Opsi tambahan.
     * @param {string} [options.userSystemPrompt] - Prompt sistem tambahan dari developer.
     * @param {string} [options.preferredModel] - Model spesifik yang diinginkan (termasuk fallback "model1||model2").
     * @param {string[]} [options.contextFilePaths] - Path file yang relevan untuk konteks.
     * @param {string} [options.taskId] - ID tugas untuk melanjutkan jika terputus (fitur lanjutan).
     * @returns {Promise<string>} - Hasil teks yang dihasilkan.
     */
    async generate(userPrompt, options = {}) {
        // 1. Susun Prompt Final
        let finalSystemPrompt = this.config.coreSystemPrompt;
        if (options.userSystemPrompt) {
            finalSystemPrompt += `\n${options.userSystemPrompt}`;
        }

        // Tambahkan konteks dari file jika diminta
        let fileContext = "";
        if (options.contextFilePaths && options.contextFilePaths.length > 0) {
            fileContext += "\n\nRelevant File Contexts:\n";
            for (const filePath of options.contextFilePaths) {
                const absolutePath = path.resolve(filePath);
                // Cek apakah file ini dipantau atau perlu dibaca ulang
                if (!this.monitoredFileContents.hasOwnProperty(absolutePath)) {
                    this._loadFileContent(absolutePath); // Baca jika belum ada di cache
                }
                const content = this.monitoredFileContents[absolutePath];
                const fileName = path.basename(absolutePath);
                if (content) {
                    fileContext += `--- START ${fileName} ---\n${content}\n--- END ${fileName} ---\n`;
                } else {
                    fileContext += `--- ${fileName}: Not found or unreadable ---\n`;
                }
            }
            // Tambahkan konteks file ke prompt pengguna atau sistem? Mari tambahkan ke pengguna.
            userPrompt += fileContext;
        }

        // 2. Tentukan Provider dan Model
        const models = (options.preferredModel || '').split(this.config.modelFallbackSyntax).map(m => m.trim()).filter(Boolean);
        let currentModel = models.length > 0 ? models[0] : null; // Coba model preferensi pertama
        let providerName = this.providers.findProviderForModel(currentModel); // Cari provider untuk model ini

        let result = null;
        let attempts = 0;
        const maxProviderAttempts = this.config.providerFallbackOrder.length * 3; // Retry sederhana

        // TODO: Implementasi Task Continuation (lebih kompleks)
        // Jika options.taskId ada, coba load state task sebelumnya

        while (!result && attempts < maxProviderAttempts) {
            attempts++;
            try {
                // Pilih provider (jika belum ditentukan oleh model) dan model
                const { provider, model, apiKey } = this.providers.getNextAvailable(providerName, currentModel, this.config.providerFallbackOrder);

                if (!provider) {
                    throw new Error("No available providers or keys found.");
                }

                Logger.debug(`[ALMA AI] Attempt ${attempts}: Using ${provider.name} with model ${model}`);

                // 3. Panggil Provider
                result = await provider.generate(finalSystemPrompt, userPrompt, model, apiKey);

                // Jika berhasil, reset state error provider/key ini
                this.stateManager.updateProviderState(provider.name, apiKey, { errorCount: 0 });
                // TODO: Simpan state task sukses jika menggunakan taskId

            } catch (error) {
                Logger.warn(`[ALMA AI] Generation failed (Attempt ${attempts}):`, error.message);
                this.emit('generationError', { error, attempt: attempts });

                // Update state provider/key yang gagal
                const failedProvider = this.providers.getProvider(providerName);
                if (failedProvider) {
                   const apiKeyInUse = this.stateManager.getActiveApiKey(failedProvider.name);
                   if(apiKeyInUse) {
                       this.stateManager.incrementError(failedProvider.name, apiKeyInUse);
                   }
                }

                 // Coba model fallback jika ada
                if (models.length > 1) {
                    models.shift(); // Hapus model yang gagal
                    currentModel = models[0];
                    providerName = this.providers.findProviderForModel(currentModel); // Cari provider baru
                    Logger.debug(`[ALMA AI] Trying model fallback: ${currentModel}`);
                    continue; // Coba lagi dengan model berikutnya
                } else {
                    currentModel = null; // Habis model fallback, biarkan logika fallback provider berjalan
                }

                // Reset providerName agar fallback provider bisa berjalan
                providerName = null;

                // Implementasi jeda sebelum retry (opsional)
                await new Promise(resolve => setTimeout(resolve, 500 * attempts));
            }
        }

        if (!result) {
            Logger.error('[ALMA AI] Generation failed after all retries and fallbacks.');
            throw new Error("Failed to generate content after multiple attempts.");
        }

        this.stateManager.saveState(); // Simpan state setelah operasi
        return result;
    }

    /**
     * Membersihkan resource saat tidak lagi digunakan
     */
    shutdown() {
        if (this.fileWatcher) {
            this.fileWatcher.close();
            Logger.info('[ALMA AI] File Watcher stopped.');
        }
        if (this.acTimer) {
            clearInterval(this.acTimer);
            Logger.info('[ALMA AI] AC Timer stopped.');
        }
        this.stateManager.saveState();
        Logger.info('[ALMA AI] Core Shutdown complete.');
    }
}
