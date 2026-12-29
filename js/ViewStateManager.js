/**
 * ViewStateManager - Finite State Machine for gallery view modes
 * 
 * States:
 * - EXPLORE: 3D/2D gallery browsing
 * - PREVIEW: Single image fit-to-screen (viewer)
 * - DETAIL: Magnified high-resolution view
 */
export class ViewStateManager {
    constructor() {
        this.states = {
            EXPLORE: 'explore',
            PREVIEW: 'preview',
            DETAIL: 'detail'
        };

        this.currentState = this.states.EXPLORE;

        this.stateHooks = {
            onEnter: {},
            onExit: {}
        };

        this.transitionInProgress = false;
    }

    /**
     * Attempt to transition to a new state
     * @param {string} newState - Target state
     * @returns {boolean} - Success status
     */
    transition(newState) {
        const previousState = this.currentState;
        if (this.transitionInProgress || !this.isValidTransition(previousState, newState)) return false;

        // Guard against recursive hooks without dropping a close during a camera flight.
        this.transitionInProgress = true;
        try {
            this.stateHooks.onExit[previousState]?.(newState);
            this.currentState = newState;
            this.stateHooks.onEnter[newState]?.(previousState);
            return true;
        } finally {
            this.transitionInProgress = false;
        }
    }

    /**
     * Validate state transition
     */
    isValidTransition(from, to) {
        if (from === to) return false;

        const validTransitions = {
            explore: ['preview'],
            preview: ['explore', 'detail'],
            detail: ['preview', 'explore'] // Allow closing viewer from magnified state
        };

        return validTransitions[from]?.includes(to) ?? false;
    }

    /**
     * Register lifecycle hooks
     * @param {string} state - State name
     * @param {string} hookType - 'onEnter' or 'onExit'
     * @param {Function} callback - Hook function
     */
    registerHook(state, hookType, callback) {
        if (!this.stateHooks[hookType]) {
            
            return;
        }

        this.stateHooks[hookType][state] = callback;
    }

    /**
     * Get current state
     */
    getState() {
        return this.currentState;
    }

    /**
     * Check if in specific state
     */
    is(state) {
        return this.currentState === state;
    }
}
