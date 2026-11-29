import { useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, type Ref } from 'react';
import { ComponentContext, MessageProcessor, type Catalog, type ComponentApi } from '@a2ui/web_core';
import type { Action } from '@a2ui/web_core/v1_0';
import type { AnswerFields } from './client/chat-draft.ts';

type Submit = (answer: AnswerFields) => void;

type SurfaceOptions<Component extends ComponentApi> = {
	catalog: Catalog<Component>;
	root: { component: string };
	action: Extract<Action, { event: unknown }>;
	parse: (value: unknown) => AnswerFields;
	submitRef?: Ref<Submit>;
	onSubmit?: Submit;
};

export function useTinkToolSurface<Component extends ComponentApi>({
	catalog, root, action, parse, submitRef, onSubmit,
}: SurfaceOptions<Component>) {
	const surfaceId = useId();
	const handler = useRef(onSubmit);
	useLayoutEffect(() => { handler.current = onSubmit; }, [onSubmit]);
	const surface = useMemo(() => {
		const processor = new MessageProcessor([catalog], undefined, {
			unifiedOutbound: true,
			outboundListener(message) {
				if (message.version !== '1.0' || !('action' in message)) return;
				const sent = message.action;
				if (sent.surfaceId === surfaceId && sent.sourceComponentId === 'root' && sent.name === action.event.name) {
					handler.current?.(parse(sent.context));
				}
			},
		});
		processor.processMessages([
			{ version: '1.0', createSurface: { surfaceId, catalogId: catalog.id } },
			{ version: '1.0', updateComponents: { surfaceId, components: [{ ...root, id: 'root' }] } },
		]);
		return processor.model.surfacesMap.get(surfaceId)!;
	}, [surfaceId, catalog, root, action, parse]);
	useImperativeHandle(submitRef, () => answer => {
		surface.dataModel.set('/answer', answer);
		const context = new ComponentContext(surface, 'root');
		void surface.dispatchAction(context.dataContext.resolveAction(action), 'root');
	}, [surface, action]);
	return surface;
}
