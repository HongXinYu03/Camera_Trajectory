# Detachable Interactive Prototype Module

This directory isolates the Wizard-of-Oz / bound-scene interactive prototype demo from the core `src/domain/` pipeline.

## How to disable without deleting code
Set `VITE_ENABLE_PROTOTYPE=false` in `.env.local` (or build env). The `Prototype` mode will be hidden from the toolbar and the app will default to real VLM `Pure JSON` mode.

## How to completely remove
1. Delete `src/experiment/prototype/`.
2. Remove the `experiment/prototype` import and `PROTOTYPE_ENABLED` branch in `src/App.vue` and `src/components/Toolbar.vue`.
