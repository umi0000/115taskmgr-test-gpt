import { Hono } from "hono";
import type { Env } from "../index";
import { authRoutes } from "./auth";
import { apiRoutes } from "./api";

export const routes = new Hono<{ Bindings: Env }>();
routes.route("/auth", authRoutes);
routes.route("/api", apiRoutes);
