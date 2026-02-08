import { TracingHeaders } from '../../extensions/tracing-headers'
import { PostHog } from '../../posthog-core'
import { assignableWindow } from '../../utils/globals'
import { PostHogConfig } from '../../types'

describe('TracingHeaders', () => {
    let instance: Partial<PostHog>
    let mockPatchXHR: jest.Mock
    let mockPatchFetch: jest.Mock
    let restoreXHR: jest.Mock
    let restoreFetch: jest.Mock

    beforeEach(() => {
        restoreXHR = jest.fn()
        restoreFetch = jest.fn()
        mockPatchXHR = jest.fn().mockReturnValue(restoreXHR)
        mockPatchFetch = jest.fn().mockReturnValue(restoreFetch)

        instance = {
            config: {
                __add_tracing_headers: ['example.com', 'app.test.com'],
            } as PostHogConfig,
            get_distinct_id: jest.fn().mockReturnValue('test-distinct-id'),
            sessionManager: { checkAndGetSessionAndWindowId: jest.fn() } as any,
        }

        assignableWindow.__PosthogExtensions__ = assignableWindow.__PosthogExtensions__ || {}
        assignableWindow.__PosthogExtensions__.tracingHeadersPatchFns = {
            _patchXHR: mockPatchXHR,
            _patchFetch: mockPatchFetch,
        }
    })

    afterEach(() => {
        delete assignableWindow.__PosthogExtensions__?.tracingHeadersPatchFns
    })

    describe('initialization with __add_tracing_headers', () => {
        it('should not throw when instance is fully initialized', () => {
            expect(() => {
                const tracingHeaders = new TracingHeaders(instance as PostHog)
                tracingHeaders.startIfEnabledOrStop()
            }).not.toThrow()
        })

        it('should not throw when instance config is undefined', () => {
            const badInstance = { config: undefined } as unknown as PostHog
            expect(() => {
                const tracingHeaders = new TracingHeaders(badInstance)
                // Manually trigger startIfEnabledOrStop with a truthy config check workaround
                // The real scenario: config exists when startIfEnabledOrStop runs but
                // _startCapturing is deferred and config becomes unavailable
                tracingHeaders.startIfEnabledOrStop()
            }).not.toThrow()
        })

        it('should gracefully handle undefined instance in _startCapturing', () => {
            // Simulate the scenario where tracingHeadersPatchFns is pre-loaded
            // and _startCapturing fires before the instance is fully ready
            const partialInstance = {
                config: {
                    __add_tracing_headers: ['example.com'],
                } as PostHogConfig,
                get_distinct_id: jest.fn().mockReturnValue('test-id'),
                sessionManager: undefined,
            } as unknown as PostHog

            expect(() => {
                const tracingHeaders = new TracingHeaders(partialInstance)
                tracingHeaders.startIfEnabledOrStop()
            }).not.toThrow()

            // Should still have called patchXHR and patchFetch since config exists
            expect(mockPatchXHR).toHaveBeenCalled()
            expect(mockPatchFetch).toHaveBeenCalled()
        })
    })

    describe('patching fetch and XHR', () => {
        it('should patch XHR and fetch with correct arguments when enabled', () => {
            const tracingHeaders = new TracingHeaders(instance as PostHog)
            tracingHeaders.startIfEnabledOrStop()

            expect(mockPatchXHR).toHaveBeenCalledWith(
                ['example.com', 'app.test.com'],
                'test-distinct-id',
                instance.sessionManager
            )
            expect(mockPatchFetch).toHaveBeenCalledWith(
                ['example.com', 'app.test.com'],
                'test-distinct-id',
                instance.sessionManager
            )
        })

        it('should capture restore functions from patch calls', () => {
            const tracingHeaders = new TracingHeaders(instance as PostHog)
            tracingHeaders.startIfEnabledOrStop()

            // Calling startIfEnabledOrStop again should NOT call patch functions again
            // because the restore functions are now stored (not undefined)
            mockPatchXHR.mockClear()
            mockPatchFetch.mockClear()

            tracingHeaders.startIfEnabledOrStop()

            expect(mockPatchXHR).not.toHaveBeenCalled()
            expect(mockPatchFetch).not.toHaveBeenCalled()
        })

        it('should not patch when __add_tracing_headers is not configured', () => {
            instance.config = { __add_tracing_headers: undefined } as PostHogConfig
            const tracingHeaders = new TracingHeaders(instance as PostHog)
            tracingHeaders.startIfEnabledOrStop()

            expect(mockPatchXHR).not.toHaveBeenCalled()
            expect(mockPatchFetch).not.toHaveBeenCalled()
        })

        it('should call restore functions when stopping', () => {
            const tracingHeaders = new TracingHeaders(instance as PostHog)
            tracingHeaders.startIfEnabledOrStop()

            // Now disable
            instance.config = { __add_tracing_headers: undefined } as PostHogConfig
            tracingHeaders.startIfEnabledOrStop()

            expect(restoreXHR).toHaveBeenCalled()
            expect(restoreFetch).toHaveBeenCalled()
        })
    })

    describe('_loadScript early return', () => {
        it('should not call loadExternalDependency when tracingHeadersPatchFns is already loaded', () => {
            const mockLoadExternalDependency = jest.fn()
            assignableWindow.__PosthogExtensions__!.loadExternalDependency = mockLoadExternalDependency

            const tracingHeaders = new TracingHeaders(instance as PostHog)
            tracingHeaders.startIfEnabledOrStop()

            // tracingHeadersPatchFns was already set in beforeEach, so loadExternalDependency
            // should NOT be called (the early return should prevent it)
            expect(mockLoadExternalDependency).not.toHaveBeenCalled()

            // But the patch functions should have been called
            expect(mockPatchXHR).toHaveBeenCalled()
            expect(mockPatchFetch).toHaveBeenCalled()
        })

        it('should call loadExternalDependency when tracingHeadersPatchFns is not loaded', () => {
            delete assignableWindow.__PosthogExtensions__!.tracingHeadersPatchFns

            const mockLoadExternalDependency = jest.fn()
            assignableWindow.__PosthogExtensions__!.loadExternalDependency = mockLoadExternalDependency

            const tracingHeaders = new TracingHeaders(instance as PostHog)
            tracingHeaders.startIfEnabledOrStop()

            expect(mockLoadExternalDependency).toHaveBeenCalledWith(
                instance,
                'tracing-headers',
                expect.any(Function)
            )

            // Patch functions should NOT have been called yet (waiting for script load)
            expect(mockPatchXHR).not.toHaveBeenCalled()
            expect(mockPatchFetch).not.toHaveBeenCalled()
        })
    })
})
