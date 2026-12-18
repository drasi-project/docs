import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { sidebarFor } from './lib/navigation';

export const onRequest = defineRouteMiddleware((context) => {
  context.locals.starlightRoute.sidebar = sidebarFor(context.locals.starlightRoute.entry.id);
});
