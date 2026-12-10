import { createRouter, createWebHistory } from "vue-router";
import HomePage from "./pages/HomePage.vue";
import AboutPage from "./pages/AboutPage.vue";
import ErrorPage from "./pages/ErrorPage.vue";

export const router = createRouter({
    history: createWebHistory(),
    routes: [
        { path: "/", name: "Home", component: HomePage },
        { path: "/about", name: "About", component: AboutPage },
        { path: "/:pathMatch(.*)*", name: "Error", component: ErrorPage },
    ],
});
