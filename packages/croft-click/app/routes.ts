import { index, route, type RouteConfig } from "@react-router/dev/routes";

export default [
	index("routes/home.tsx"),
	route("api/toolkit-usage", "routes/api.toolkit-usage.ts"),
] satisfies RouteConfig;
