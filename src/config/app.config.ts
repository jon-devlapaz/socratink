export const appConfig = {
	chatAgentPath: '/api/agents/chat',
	soundStorageKey: 'socratink-sound',
	sessionPath: '/api/session',
	conversationsPath: '/api/conversations',
	mapsPath: '/api/maps',
	libraryPath: '/api/library',
	authProvidersPath: '/api/auth/providers',
	chatConversationStorageKey: 'socratink-chat-conversation-id',
	chatConversationResetKey: 'socratink-chat-conversation-reset',
	chatTurnSettledKey: 'socratink-chat-turn-settled',
	themeStorageKey: 'socratink-theme',
	typeSizeStorageKey: 'socratink-type-size',
	libraryStorageKey: 'socratink-library',
	/** The conversation last seen with a map, so a phone keeps the map strip's room from first paint (index.html). */
	mapStripStorageKey: 'socratink-map-strip',
	gauntletVoiceStorageKey: 'socratink-gauntlet-voice',
	/** Set by a page that sends the learner to one library map; Home opens on it once. */
	homeCardOpenStorageKey: 'socratink-home-card-open',
	/** Set once Home's underline has drawn itself on this device. */
	beginDrawnStorageKey: 'socratink-begin-drawn',
	defaultLocalBaseUrl: 'http://127.0.0.1:3001/v1',
	defaultLocalModelId: 'auto',
	vercelAiGatewayBaseUrl: 'https://ai-gateway.vercel.sh/v1',
	vercelAiGatewayModelId: 'xiaomi/mimo-v2.6-flash',
	openAiBaseUrl: 'https://api.openai.com/v1',
	anthropicBaseUrl: 'https://api.anthropic.com',
	vercelAiGatewayFallbackModelIds: ['minimax/minimax-m3.1-flash'],
} as const;
