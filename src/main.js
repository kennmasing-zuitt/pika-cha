import "bootstrap/dist/css/bootstrap.min.css";
import "bootstrap/dist/js/bootstrap.bundle.min.js";
import "bootstrap-icons/font/bootstrap-icons.min.css";
import "notyf/notyf.min.css";
import "./styles/theme.css";
import "./styles/ceremonial-mischief.css";

import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
import { initTheme } from "./lib/theme.js";
import { router } from "./router/index.js";

initTheme();

const app = createApp(App);

// Pinia first: the router guards read the auth store during the first navigation.
app.use(createPinia());

app.use(router);

app.mount("#app");
