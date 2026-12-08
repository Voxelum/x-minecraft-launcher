declare module '@earendil-works/pi-ai/api/openai-completions.lazy' {
  export function openAICompletionsApi(): import('@earendil-works/pi-ai').ProviderStreams
}

declare module '@earendil-works/pi-ai/api/openai-responses.lazy' {
  export function openAIResponsesApi(): import('@earendil-works/pi-ai').ProviderStreams
}

declare module '@earendil-works/pi-ai/api/anthropic-messages.lazy' {
  export function anthropicMessagesApi(): import('@earendil-works/pi-ai').ProviderStreams
}

declare module '@earendil-works/pi-ai/api/google-generative-ai.lazy' {
  export function googleGenerativeAIApi(): import('@earendil-works/pi-ai').ProviderStreams
}
