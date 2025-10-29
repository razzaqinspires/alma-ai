// alma-providers.js
import { Logger } from './Logger.js';
import { GoogleGenerativeAI } from "@google/generative-ai"; // Perlu diinstall: npm install @google/generative-ai

// Placeholder untuk API Groq dan ChatGPT (perlu library/fetch yang sesuai)
// import Groq from "groq-sdk"; // npm install groq-sdk
// import OpenAI from "openai"; // npm install openai

// Implementasi Exponential Backoff
async function fetchWithBackoff(url, options, maxRetries = 5) {
    let attempts = 0;
    while (attempts < maxRetries) {
        try {
            const response = await fetch(url, options);
            if (!response.ok) {
                // Handle non-2xx responses specifically if needed
                if (response.status === 429 || response.status >= 500) {
                    // Rate limit or server error, trigger retry
                    throw new Error(`HTTP error ${response.status}`);
                }
                // Other client errors might not be worth retrying
                return response; // Return the error response
            }
            return response; // Success
        } catch (error) {
            attempts++;
            if (attempts >= maxRetries) {
                throw error; // Max retries reached
            }
            const delay = Math.pow(2, attempts -1) * 1000 + Math.random() * 100; // Exponential backoff with jitter
            Logger.debug(`[ALMA Providers] fetch error (attempt ${attempts}), retrying in ${delay.toFixed(0)}ms...`, error.message);
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}


/**
 * Mengelola interaksi dengan berbagai provider AI (Gemini, Groq, ChatGPT)
 */
export class AlmaProviders {
    constructor(providerConfig, stateManager) {
        this.config = providerConfig;
        this.stateManager = stateManager;
        this.providers = {};

        // Inisialisasi provider yang memiliki config
        if (this.config.gemini && this.config.gemini.apiKeys.length > 0) {
            this.providers.gemini = this._createGeminiProvider();
        }
        if (this.config.groq && this.config.groq.apiKeys.length > 0) {
            this.providers.groq = this._createGroqProvider();
        }
        if (this.config.chatgpt && this.config.chatgpt.apiKeys.length > 0) {
            this.providers.chatgpt = this._createChatGptProvider();
        }
    }

    /**
     * Membuat instance provider Gemini
     */
    _createGeminiProvider() {
        return {
            name: 'gemini',
            generate: async (systemPrompt, userPrompt, model, apiKey) => {
                const genAI = new GoogleGenerativeAI(apiKey);
                const geminiModel = genAI.getGenerativeModel({
                    model: model || this.config.gemini.defaultModel,
                    systemInstruction: systemPrompt,
                 });
                try {
                     // Note: GoogleGenerativeAI library handles retries internally to some extent
                    const result = await geminiModel.generateContent(userPrompt);
                    const response = result.response;
                     if (response.promptFeedback?.blockReason) {
                        throw new Error(`Content blocked: ${response.promptFeedback.blockReason}`);
                    }
                    return response.text();
                } catch (error) {
                    // Check for common errors indicating API key issues or rate limits
                    if (error.message.includes('API key not valid') || error.status === 429) {
                        this.stateManager.markApiKeyExhausted('gemini', apiKey);
                    }
                    throw error; // Re-throw for fallback logic
                }
            },
            // Fungsi untuk memeriksa apakah model didukung (opsional)
            supportsModel: (modelName) => modelName.startsWith('gemini-'),
        };
    }

    /**
     * Membuat instance provider Groq (Implementasi Placeholder)
     */
    _createGroqProvider() {
         // const groq = new Groq({ apiKey: "DUMMY" }); // API key akan di-pass saat generate
         return {
            name: 'groq',
            generate: async (systemPrompt, userPrompt, model, apiKey) => {
                const apiUrl = 'https://api.groq.com/openai/v1/chat/completions';
                const headers = {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                };
                const body = JSON.stringify({
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userPrompt }
                    ],
                    model: model || this.config.groq.defaultModel,
                });

                try {
                    const response = await fetchWithBackoff(apiUrl, { method: 'POST', headers, body });
                    const data = await response.json();

                    if (!response.ok) {
                        const errorMsg = data.error?.message || `Groq API Error: ${response.status}`;
                        // Check for common errors
                        if (response.status === 401 || response.status === 403) {
                             this.stateManager.markApiKeyExhausted('groq', apiKey);
                        } else if (response.status === 429) {
                             this.stateManager.markApiKeyExhausted('groq', apiKey, true); // Mark as potentially temporary (rate limited)
                        }
                        throw new Error(errorMsg);
                    }

                    return data.choices[0]?.message?.content?.trim() || '';
                } catch (error) {
                    // Handle generic fetch errors or specific API errors
                     if (error.message.includes('rate limit')) {
                        this.stateManager.markApiKeyExhausted('groq', apiKey, true);
                    }
                    throw error; // Re-throw for fallback logic
                }
            },
            supportsModel: (modelName) => modelName.startsWith('llama') || modelName.startsWith('mixtral') || modelName.startsWith('gemma'), // Contoh
        };
    }

    /**
     * Membuat instance provider ChatGPT/OpenAI (Implementasi Placeholder)
     */
     _createChatGptProvider() {
        // const openai = new OpenAI({ apiKey: "DUMMY" }); // API key akan di-pass saat generate
        return {
            name: 'chatgpt',
            generate: async (systemPrompt, userPrompt, model, apiKey) => {
                const apiUrl = 'https://api.openai.com/v1/chat/completions'; // Atau endpoint Azure/lainnya
                const headers = {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                };
                const body = JSON.stringify({
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userPrompt }
                    ],
                    model: model || this.config.chatgpt.defaultModel,
                });

                 try {
                    const response = await fetchWithBackoff(apiUrl, { method: 'POST', headers, body });
                    const data = await response.json();

                    if (!response.ok) {
                        const errorMsg = data.error?.message || `OpenAI API Error: ${response.status}`;
                         if (response.status === 401 || response.status === 403 || errorMsg.includes('Incorrect API key')) {
                             this.stateManager.markApiKeyExhausted('chatgpt', apiKey);
                        } else if (response.status === 429 || errorMsg.includes('Rate limit')) {
                             this.stateManager.markApiKeyExhausted('chatgpt', apiKey, true);
                        }
                        throw new Error(errorMsg);
                    }
                    return data.choices[0]?.message?.content?.trim() || '';
                } catch (error) {
                     if (error.message.includes('rate limit')) {
                        this.stateManager.markApiKeyExhausted('chatgpt', apiKey, true);
                    }
                    throw error;
                }
            },
            supportsModel: (modelName) => modelName.startsWith('gpt-'),
        };
    }


    /**
     * Mencari provider pertama yang mendukung model tertentu.
     * @param {string|null} modelName - Nama model.
     * @returns {string|null} Nama provider atau null jika tidak ditemukan.
     */
     findProviderForModel(modelName) {
        if (!modelName) return null;
        for (const name in this.providers) {
            if (this.providers[name].supportsModel && this.providers[name].supportsModel(modelName)) {
                return name;
            }
        }
        return null; // Jika model tidak secara eksplisit didukung oleh provider manapun
    }


    /**
     * Mendapatkan provider berdasarkan nama
     */
    getProvider(name) {
        return this.providers[name];
    }

    /**
     * Mendapatkan provider, model, dan API key berikutnya yang tersedia,
     * mengimplementasikan logika fallback provider dan key.
     * @param {string|null} preferredProviderName - Nama provider yang diutamakan.
     * @param {string|null} preferredModelName - Nama model yang diutamakan.
     * @param {string[]} fallbackOrder - Urutan fallback provider ['gemini', 'groq', ...].
     * @returns {{provider: object, model: string, apiKey: string}|{provider: null}}
     */
    getNextAvailable(preferredProviderName, preferredModelName, fallbackOrder) {
        const checkedProviders = new Set();

        // 1. Coba provider pilihan (jika ada dan valid)
        if (preferredProviderName && this.providers[preferredProviderName]) {
            const provider = this.providers[preferredProviderName];
            const apiKey = this.stateManager.getActiveApiKey(provider.name, this.config[provider.name]?.apiKeys);
            if (apiKey) {
                // Tentukan model: preferensi > default provider > fallback (jika perlu nanti)
                const model = preferredModelName || this.config[provider.name]?.defaultModel;
                return { provider, model, apiKey };
            }
            checkedProviders.add(preferredProviderName); // Tandai sudah dicek
        }

        // 2. Coba provider berdasarkan model pilihan (jika provider belum ditentukan)
        if (!preferredProviderName && preferredModelName) {
            const providerForModel = this.findProviderForModel(preferredModelName);
            if (providerForModel && this.providers[providerForModel] && !checkedProviders.has(providerForModel)) {
                 const provider = this.providers[providerForModel];
                 const apiKey = this.stateManager.getActiveApiKey(provider.name, this.config[provider.name]?.apiKeys);
                 if (apiKey) {
                     return { provider, model: preferredModelName, apiKey };
                 }
                 checkedProviders.add(providerForModel);
            }
        }


        // 3. Iterasi melalui urutan fallback provider
        for (const providerName of fallbackOrder) {
            if (this.providers[providerName] && !checkedProviders.has(providerName)) {
                const provider = this.providers[providerName];
                const apiKey = this.stateManager.getActiveApiKey(provider.name, this.config[provider.name]?.apiKeys);
                if (apiKey) {
                    // Gunakan model default provider ini
                    const model = this.config[provider.name]?.defaultModel;
                    return { provider, model, apiKey };
                }
                 checkedProviders.add(providerName);
            }
        }

        // 4. Jika semua gagal
        Logger.error("[ALMA Providers] No available providers or API keys found after checking all fallbacks.");
        return { provider: null, model: null, apiKey: null };
    }
}
