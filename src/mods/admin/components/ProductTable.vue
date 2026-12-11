<script setup>
    import { formatPrice } from "../../../lib/money.js";
    import ProductSwitch from "./ProductSwitch.vue";
    import StatusChip from "./StatusChip.vue";

    defineProps({
        products: { type: Array, required: true },
        // _id of the row whose activate/deactivate request is in flight.
        busyId: { type: String, default: "" },
    });
    defineEmits(["edit", "toggle"]);
</script>

<template>
    <!-- Explicit roles: below 768px CSS turns rows into cards, which would drop the native table semantics. -->
    <table class="cm-admin-table" role="table" aria-label="Products">
        <thead role="rowgroup">
            <tr role="row">
                <th role="columnheader" scope="col">Name</th>
                <th role="columnheader" scope="col" class="cm-admin-col-description">
                    Description
                </th>
                <th role="columnheader" scope="col">Price</th>
                <th role="columnheader" scope="col">Status</th>
                <th role="columnheader" scope="col" class="cm-admin-col-actions">Actions</th>
            </tr>
        </thead>
        <tbody role="rowgroup">
            <tr v-for="product in products" :key="product._id" role="row" class="cm-admin-row">
                <td role="cell" class="cm-admin-name">{{ product.name }}</td>
                <td role="cell" class="cm-admin-col-description cm-admin-description">
                    {{ product.description }}
                </td>
                <td role="cell" class="cm-admin-price">{{ formatPrice(product.price) }}</td>
                <td role="cell" class="cm-admin-status">
                    <StatusChip :active="product.isActive === true" />
                </td>
                <td role="cell" class="cm-admin-actions">
                    <button
                        class="cm-admin-edit"
                        type="button"
                        :aria-label="`Edit ${product.name}`"
                        @click="$emit('edit', product)"
                    >
                        Edit
                    </button>
                    <ProductSwitch
                        :product="product"
                        :busy="busyId === product._id"
                        @toggle="$emit('toggle', $event)"
                    />
                </td>
            </tr>
        </tbody>
    </table>
</template>
