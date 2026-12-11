import { createRouter, createWebHistory } from "vue-router";
import ErrorPage from "../components/ErrorPage.vue";
import AppLayout from "../layouts/AppLayout.vue";
import HomePage from "../mods/catalog/pages/HomePage.vue";

export const routes = [
    {
        path: "/",
        component: AppLayout,
        children: [
            { path: "", name: "Home", component: HomePage },
            { path: ":pathMatch(.*)*", name: "Error", component: ErrorPage },
        ],
    },
];

export const router = createRouter({
    history: createWebHistory(),
    routes,
});
