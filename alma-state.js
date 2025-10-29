// alma-state.js
import fs from 'fs';
import path from 'path';
import { Logger } from './Logger.js';

const STATE_FILE = 'alma_state.json';

/**
 * Mengelola state ALMA AI, terutama status API key.
 */
export class AlmaStateManager {
    constructor(stateDir) {
        this.stateDirPath = path.resolve(stateDir);
        this.stateFilePath = path.join(this.stateDirPath, STATE_FILE);
        this.state = {
            providerStates: {}, // { gemini: { activeKeyIndex: 0, keyStatus: [{key: "...", errors: 0, exhausted: false, temporary: false}, ...] }, ... }
            stats: { totalGenerations: 0, totalErrors: 0 },
            // State untuk task continuation bisa ditambahkan di sini
            // ongoingTasks: {} // { taskId: { stateData, lastProvider, lastModel } }
        };
        this._ensureDirExists();
    }

    _ensureDirExists() {
        if (!fs.existsSync(this.stateDirPath)) {
            try {
                fs.mkdirSync(this.stateDirPath, { recursive: true });
            } catch (error) {
                Logger.error(`[ALMA State] Failed to create state directory: ${this.stateDirPath}`, error);
            }
        }
    }

    loadState() {
        if (fs.existsSync(this.stateFilePath)) {
            try {
                const data = fs.readFileSync(this.stateFilePath, 'utf-8');
                const loadedState = JSON.parse(data);
                // Lakukan merge hati-hati, jangan timpa struktur default
                if (loadedState.providerStates) this.state.providerStates = loadedState.providerStates;
                if (loadedState.stats) this.state.stats = loadedState.stats;
                // if (loadedState.ongoingTasks) this.state.ongoingTasks = loadedState.ongoingTasks;
                Logger.info('[ALMA State] Loaded previous state.');
            } catch (error) {
                Logger.error('[ALMA State] Failed to load state file:', error);
                // Reset state jika file rusak? Atau coba backup? Untuk sekarang, log error.
            }
        } else {
             Logger.info('[ALMA State] No previous state file found, starting fresh.');
        }
    }

    saveState() {
        try {
            const data = JSON.stringify(this.state, null, 2);
            fs.writeFileSync(this.stateFilePath, data, 'utf-8');
             Logger.debug('[ALMA State] State saved.');
        } catch (error) {
            Logger.error('[ALMA State] Failed to save state file:', error);
        }
    }

    getState() {
        // Return salinan state agar tidak termutasi langsung
        return JSON.parse(JSON.stringify(this.state));
    }

    /**
     * Mendapatkan API key aktif berikutnya untuk provider, menerapkan fallback.
     * @param {string} providerName - Nama provider (e.g., 'gemini').
     * @param {string[]} availableApiKeys - Daftar key dari config.
     * @returns {string|null} API key yang valid atau null.
     */
    getActiveApiKey(providerName, availableApiKeys = []) {
        if (!availableApiKeys || availableApiKeys.length === 0) return null;

        // Inisialisasi state provider jika belum ada
        if (!this.state.providerStates[providerName]) {
            this.state.providerStates[providerName] = {
                activeKeyIndex: 0,
                keyStatus: availableApiKeys.map(key => ({ key, errors: 0, exhausted: false, temporary: false }))
            };
        }

        const providerState = this.state.providerStates[providerName];
        const numKeys = providerState.keyStatus.length;

        // Sinkronkan keyStatus dengan availableApiKeys jika config berubah
        if (numKeys !== availableApiKeys.length || !providerState.keyStatus.every((ks, i) => ks.key === availableApiKeys[i])) {
             Logger.info(`[ALMA State] API keys for ${providerName} seem to have changed. Resetting state.`);
             providerState.keyStatus = availableApiKeys.map(key => ({ key, errors: 0, exhausted: false, temporary: false }));
             providerState.activeKeyIndex = 0;
             // Mungkin perlu merge status lama jika key masih ada? Untuk simpel, kita reset.
        }


        let initialIndex = providerState.activeKeyIndex % numKeys;
        let currentIndex = initialIndex;

        do {
            const keyInfo = providerState.keyStatus[currentIndex];

            // Reset status temporary jika sudah lewat waktu tertentu? (Untuk sekarang tidak)

            if (!keyInfo.exhausted) {
                // Key ini bisa dicoba
                providerState.activeKeyIndex = currentIndex; // Ingat index terakhir yang dicoba
                return keyInfo.key;
            }

            // Pindah ke key berikutnya
            currentIndex = (currentIndex + 1) % numKeys;
        } while (currentIndex !== initialIndex); // Loop sampai kembali ke awal

        // Jika semua key exhausted
        Logger.error(`[ALMA State] All API keys for ${providerName} are marked as exhausted.`);
        // Mungkin reset semua status temporary di sini?
        let didReset = false;
        providerState.keyStatus.forEach(ks => {
            if(ks.temporary) {
                ks.exhausted = false;
                ks.temporary = false;
                ks.errors = 0;
                didReset = true;
            }
        });
        if(didReset) {
            Logger.info(`[ALMA State] Resetting temporarily exhausted keys for ${providerName}. Retrying key selection.`);
            // Coba lagi setelah reset
             initialIndex = providerState.activeKeyIndex % numKeys;
             currentIndex = initialIndex;
             do {
                 const keyInfo = providerState.keyStatus[currentIndex];
                 if (!keyInfo.exhausted) {
                    providerState.activeKeyIndex = currentIndex;
                    return keyInfo.key;
                 }
                 currentIndex = (currentIndex + 1) % numKeys;
             } while (currentIndex !== initialIndex);
        }


        return null; // Benar-benar tidak ada key yang bisa dipakai
    }

    /**
     * Menandai API key sebagai habis (exhausted).
     * @param {string} providerName
     * @param {string} apiKey
     * @param {boolean} temporary - Apakah ini error sementara (rate limit)?
     */
    markApiKeyExhausted(providerName, apiKey, temporary = false) {
        if (this.state.providerStates[providerName]) {
            const keyInfo = this.state.providerStates[providerName].keyStatus.find(k => k.key === apiKey);
            if (keyInfo) {
                keyInfo.exhausted = true;
                keyInfo.temporary = temporary;
                Logger.warn(`[ALMA State] Marked API key ${apiKey.substring(0, 5)}... for ${providerName} as ${temporary ? 'temporarily' : 'permanently'} exhausted.`);
                // Pindahkan activeKeyIndex ke berikutnya agar tidak langsung mencoba key ini lagi
                const numKeys = this.state.providerStates[providerName].keyStatus.length;
                this.state.providerStates[providerName].activeKeyIndex = (this.state.providerStates[providerName].activeKeyIndex + 1) % numKeys;
                this.saveState();
            }
        }
    }

    /**
     * Mencatat error untuk API key tertentu.
     * @param {string} providerName
     * @param {string} apiKey
     */
     incrementError(providerName, apiKey) {
        if (this.state.providerStates[providerName]) {
            const keyInfo = this.state.providerStates[providerName].keyStatus.find(k => k.key === apiKey);
            if (keyInfo) {
                keyInfo.errors = (keyInfo.errors || 0) + 1;
                this.state.stats.totalErrors = (this.state.stats.totalErrors || 0) + 1;
                // Pertimbangkan untuk markExhausted jika error > batas tertentu?
                // if (keyInfo.errors > 5) {
                //     this.markApiKeyExhausted(providerName, apiKey, true); // Anggap temporary dulu
                // }
                this.saveState();
            }
        }
    }


    /**
     * Memperbarui state provider/key, misal reset error count.
     */
    updateProviderState(providerName, apiKey, updates) {
         if (this.state.providerStates[providerName]) {
            const keyInfo = this.state.providerStates[providerName].keyStatus.find(k => k.key === apiKey);
            if (keyInfo) {
                Object.assign(keyInfo, updates);
                // No need to save state immediately, let generate() handle it.
            }
        }
    }

    // --- Metodologi Task Continuation (Placeholder) ---
    // saveTaskState(taskId, data) {
    //     this.state.ongoingTasks[taskId] = data;
    //     this.saveState();
    // }
    // loadTaskState(taskId) {
    //     return this.state.ongoingTasks[taskId];
    // }
    // completeTask(taskId) {
    //     delete this.state.ongoingTasks[taskId];
    //     this.saveState();
    // }
}
