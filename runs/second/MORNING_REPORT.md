# 61 tested rollbacks are ready

Nothing was merged.

**61** ready · **23** Git could not do · **45 of 57** same as Git's own undo · spent (estimated) **$32.05**

The cost of 1 run that was cut off is not known.

Akashog123/fastify, night of 2026-12-23. Times are UTC+05:30.

## The night, hour by hour

| Hour | Changes finished | Of these ready | What else happened |
| --- | --- | --- | --- |
| 2026-12-23 07:00 | 3 | 3 |  |
| 2026-12-23 08:00 | 18 | 11 |  |
| 2026-12-23 09:00 | 19 | 4 | The model server was not reachable for 5 min, 09:18 to 09:22. |
| 2026-12-23 10:00 | 16 | 9 |  |
| 2026-12-23 11:00 | 17 | 7 | The model server was not reachable for 7 min, 11:47 to 11:55. |
| 2026-12-23 12:00 | 18 | 9 |  |
| 2026-12-23 13:00 | 20 | 11 | SonarQube was not reachable for 6 min, 13:53 to 13:59. |
| 2026-12-23 14:00 | 9 | 7 |  |

[**Do not undo 19 of these changes: a known flaw would come back. 4 need another undo first.**](#do-not-pull-these)

Tirion matched Git's exact undo in 45 of 57 cases where Git could do it alone. 1 more had no turn or no finished rollback, so there was nothing to compare.

## Pull these if you must

| Change | Git alone | Tests that notice | Undo it |
| --- | --- | --- | --- |
| [#7095 feat: reject body content types missing from route schema](<https://github.com/Akashog123/fastify/pull/125>) | could not | test/schema-validation.test.js: Accept requests without a body on routes with a content map and 7 more | npx ripcord undo 7095 |
| [#7299 feat!: move the serializerOpts option to schemaController.serializerOptions](<https://github.com/Akashog123/fastify/pull/126>) | could not | test/fastify-instance.test.js: fastify instance throws when the removed serializerOpts option is set and 12 more | npx ripcord undo 7299 |
| [#7356 perf: keep route contexts on a single hidden class](<https://github.com/Akashog123/fastify/pull/128>) | could not | test/internals/context.test.js: route contexts share the same shape whatever schemas they declare | npx ripcord undo 7356 |
| [#7217 fix: reject a handlerTimeout above the Node.js timer limit](<https://github.com/Akashog123/fastify/pull/130>) | could not | test/handler-timeout.test.js: route-level handlerTimeout rejects values above the Node.js timer limit and 1 more | npx ripcord undo 7217 |
| [#7243 fix(logger): route all internal log lines through LogController (changes a security fix, read its card)](<https://github.com/Akashog123/fastify/pull/133>) | could not | test/internals/logger.test.js: clientError and 20 more | npx ripcord undo 7243 |
| [#7132 feat!: fail closed when a response content type is not declared in the content map](<https://github.com/Akashog123/fastify/pull/134>) | could not | test/schema-serialization.test.js: Different content types and 1 more | npx ripcord undo 7132 |
| [#6929 fix: remove error when HTTP QUERY request has empty body](<https://github.com/Akashog123/fastify/pull/138>) | could not | test/internals/errors.test.js: ensure name and codes of Errors are identical and 8 more | npx ripcord undo 6929 |
| [#7049 perf: decode string bodies once instead of per chunk (changes a security fix, read its card)](<https://github.com/Akashog123/fastify/pull/137>) | could not | test/content-parser.test.js: string body with invalid UTF-8 is not treated as a content-length mismatch | npx ripcord undo 7049 |
| [#7018 perf: avoid redundant request-part reads during validation](<https://github.com/Akashog123/fastify/pull/141>) | could not | test/internals/validation.test.js: validate reads only the validated body once (async) and 8 more | npx ripcord undo 7018 |
| [#6909 refactor!: remove FSTDEP025 (changes a security fix, read its card)](<https://github.com/Akashog123/fastify/pull/152>) | could not | test/http-methods/custom-http-methods.test.js: addHttpMethod rejects an implicit override of an existing method and 9 more | npx ripcord undo 6909 |
| [#6913 refactor!: remove FSTDEP023 deprecation (changes a security fix, read its card)](<https://github.com/Akashog123/fastify/pull/155>) | could not | test/internals/initial-config.test.js: Should not have issues when passing stream options to Pino.js and 1 more | npx ripcord undo 6913 |
| [#6915 refactor!: disable error handler overrides by default](<https://github.com/Akashog123/fastify/pull/156>) | could not | test/set-error-handler.test.js: setErrorHandler should throw by default if called more than once in a child scope and 1 more | npx ripcord undo 6915 |
| [#6845 fix: clear trailer state when removing all trailers](<https://github.com/Akashog123/fastify/pull/158>) | could not | test/reply-trailers.test.js: remove all trailers should behave like no trailers were registered and 1 more | npx ripcord undo 6845 |
| [#6854 perf: reuse cached content types for response serialization](<https://github.com/Akashog123/fastify/pull/161>) | could not | test/schema-serialization.test.js: reuse parsed content type when selecting response serializer | npx ripcord undo 6854 |
| [#6680 fix: derive request.port from request.host](<https://github.com/Akashog123/fastify/pull/163>) | could not | test/internals/request.test.js: Request with trust proxy - x-forwarded-host header has precedence over host | npx ripcord undo 6680 |
| [#6753 fix: make hasRequestDecorator/hasReplyDecorator recognize constructor-assigned built-in properties](<https://github.com/Akashog123/fastify/pull/167>) | could not | test/decorator-instance-properties.test.js: decorateReply throws FST_ERR_DEC_ALREADY_PRESENT for built-in reply properties and 3 more | npx ripcord undo 6753 |
| [#6774 fix: replace AssertionError with FST_ERR_PLUGIN_DEPENDENCY_NOT_REGISTERED in checkDependencies](<https://github.com/Akashog123/fastify/pull/169>) | could not | test/internals/errors.test.js: ensure name and codes of Errors are identical and 9 more | npx ripcord undo 6774 |
| [#6458 fix: enable diagnostics tracking for async error handlers](<https://github.com/Akashog123/fastify/pull/171>) | could not | test/diagnostics-channel/async-error-handler.test.js: diagnostics channel tracks async operations in async error handlers | npx ripcord undo 6458 |
| [#6684 fix: guard forwarded host and protocol on socket presence](<https://github.com/Akashog123/fastify/pull/174>) | could not | test/internals/request.test.js: Request with trust proxy and null socket does not trust x-forwarded-host/proto and 2 more | npx ripcord undo 6684 |
| [#6523 fix: validate invalid route logLevel at registration](<https://github.com/Akashog123/fastify/pull/177>) | could not | test/internals/errors.test.js: ensure name and codes of Errors are identical and 9 more | npx ripcord undo 6523 |
| [#6653 feat: add request.mediaType](<https://github.com/Akashog123/fastify/pull/179>) | could not | test/request-media-type.test.js: request.mediaType should match the content-type header and 3 more | npx ripcord undo 6653 |
| [#6603 Fix port parsing](<https://github.com/Akashog123/fastify/pull/181>) | could not | test/request-port.test.js: .port parses port correctly | npx ripcord undo 6603 |
| [#6515 fix: avoid mutating shared routerOptions across instances](<https://github.com/Akashog123/fastify/pull/188>) | could not | test/router-options.test.js: Should allow reusing a routerOptions object across instances and 1 more | npx ripcord undo 6515 |

<details class="more-ready"><summary>38 more that Git can undo by itself too</summary>

| Change | Git alone | Tests that notice | Undo it |
| --- | --- | --- | --- |
| [#7388 feat!: normalize body and response schema content type keys](<https://github.com/Akashog123/fastify/pull/127>) | same result | test/internals/errors.test.js: ensure name and codes of Errors are identical and 17 more | npx ripcord undo 7388 |
| [#7097 feat!: enable routerOptions.compile by default](<https://github.com/Akashog123/fastify/pull/129>) | same result | test/internals/initial-config.test.js: Should not have issues when passing stream options to Pino.js and 2 more | npx ripcord undo 7097 |
| [#7381 fix(404): route unknown HTTP/2 methods to the not-found handler](<https://github.com/Akashog123/fastify/pull/132>) | same result | test/http2/unknown-http-method.test.js: encapsulated not-found handler and 2 more | npx ripcord undo 7381 |
| [#7380 perf: do not read req.headers in the route handler](<https://github.com/Akashog123/fastify/pull/135>) | different result | test/request-headers-lazy.test.js: does not read the request headers for a route that does not use them | npx ripcord undo 7380 |
| [#7027 fix: omit response body for 205 and 304 responses](<https://github.com/Akashog123/fastify/pull/139>) | same result | test/reply-code.test.js: code should handle 205 and 1 more | npx ripcord undo 7027 |
| [#7365 perf(request): resolve the host once per hostname lookup](<https://github.com/Akashog123/fastify/pull/146>) | different result | test/internals/request.test.js: hostname resolves the trusted host once per read | npx ripcord undo 7365 |
| [#7287 fix(reply): do not forward hop-by-hop and stale framing headers from a Response](<https://github.com/Akashog123/fastify/pull/153>) | same result | test/http2/response-hop-by-hop.test.js: http2 does not forward HTTP/1 connection headers from a Response and 1 more | npx ripcord undo 7287 |
| [#6990 fix: key the serialization cache by httpStatus and contentType](<https://github.com/Akashog123/fastify/pull/159>) | different result | test/internals/reply-serialize.test.js: Should compile a new serialize fn when the metadata changes | npx ripcord undo 6990 |
| [#7270 fix(server): do not crash when the interface list cannot be enumerated](<https://github.com/Akashog123/fastify/pull/160>) | same result | test/listen.1.test.js: listen works when the interface list cannot be enumerated | npx ripcord undo 7270 |
| [#7250 fix: configure the router with the validated boolean router options](<https://github.com/Akashog123/fastify/pull/162>) | same result | test/router-options.test.js: router is configured with the validated value of boolean router options | npx ripcord undo 7250 |
| [#7233 fix: use "URI Too Long" as the error label for FST_ERR_MAX_PARAM_LENGTH](<https://github.com/Akashog123/fastify/pull/164>) | same result | test/router-options.test.js: Should honor maxParamLength option | npx ripcord undo 7233 |
| [7e0c8febb2 fix(route): apply prefixTrailingSlash to HEAD routes declared explicitly](<https://github.com/Akashog123/fastify/pull/166>) | same result | test/route.7.test.js: HEAD routes declared explicitly follow prefixTrailingSlash: 'both' and 1 more | npx ripcord undo c-7e0c8febb2 |
| [#7155 feat(route): identify generated HEAD routes in onRoute](<https://github.com/Akashog123/fastify/pull/168>) | different result | test/route.8.test.js: onRoute identifies generated HEAD routes | npx ripcord undo 7155 |
| [#7124 fix(decorators): evaluate instance getters once in getDecorator](<https://github.com/Akashog123/fastify/pull/172>) | same result | test/decorator.test.js: getDecorator should bind the function returned by a getter once and 1 more | npx ripcord undo 7124 |
| [#7121 feat(hooks): support disposables in onClose hook](<https://github.com/Akashog123/fastify/pull/180>) | same result | test/close-disposable.test.js: addHook onClose ignores fulfillment value from Symbol.asyncDispose and 7 more | npx ripcord undo 7121 |
| [#7057 perf!: create default validation errors without a stack trace](<https://github.com/Akashog123/fastify/pull/182>) | same result | test/internals/errors.test.js: FST_ERR_BAD_URL and 10 more | npx ripcord undo 7057 |
| [#7118 fix: contain synchronous throws from custom content type parsers](<https://github.com/Akashog123/fastify/pull/184>) | same result | test/content-parser.test.js: a thrown error with a statusCode is preserved and 2 more | npx ripcord undo 7118 |
| [#7089 fix: clamp error statusCode between 400 and 599 with 500 fallback](<https://github.com/Akashog123/fastify/pull/187>) | different result | test/diagnostics-channel/error-status.test.js: diagnostics channel error event should report 500 for error with statusCode >= 600 and 1 more | npx ripcord undo 7089 |
| [#6953 fix(reply): send stream trailers after the stream actually finishes](<https://github.com/Akashog123/fastify/pull/189>) | same result | test/reply-trailers.test.js: send trailers when payload is a pre-ended Readable stream and 1 more | npx ripcord undo 6953 |
| [#7068 fix: copy a set-cookie array passed to reply.header instead of storing it](<https://github.com/Akashog123/fastify/pull/190>) | same result | test/internals/reply.test.js: reply.header does not mutate a set-cookie array passed by the caller | npx ripcord undo 7068 |
| [#7054 fix: resolve reply.mediaType from raw response headers](<https://github.com/Akashog123/fastify/pull/191>) | same result | test/reply-media-type.test.js: reply.mediaType should match case-insensitive content-type set via raw.setHeader and 1 more | npx ripcord undo 7054 |
| [#7001 fix: omit absent compileSerializationSchema metadata instead of passing null](<https://github.com/Akashog123/fastify/pull/194>) | same result | test/internals/reply-serialize.test.js: Reply#compileSerializationSchema omits absent metadata instead of passing null | npx ripcord undo 7001 |
| [#7056 perf: avoid resetting the level of request child loggers](<https://github.com/Akashog123/fastify/pull/196>) | same result | test/child-logger-factory.test.js: request child loggers only receive a level when the route sets one | npx ripcord undo 7056 |
| [#7039 perf: read the merged headers once in the trust proxy getters](<https://github.com/Akashog123/fastify/pull/199>) | same result | test/internals/request.test.js: Request with trust proxy - host getter reads the merged headers once and 1 more | npx ripcord undo 7039 |
| [#6719 Fix prefix route options url](<https://github.com/Akashog123/fastify/pull/202>) | same result | test/route-prefix.test.js: reports the canonical route url for hidden prefix trailing slash route | npx ripcord undo 6719 |
| [#6940 fix: run preClose hook exactly once per declaring instance](<https://github.com/Akashog123/fastify/pull/203>) | same result | test/close.test.js: preClose runs exactly once with a child plugin and 1 more | npx ripcord undo 6940 |
| [#6860 fix: remove raw response headers](<https://github.com/Akashog123/fastify/pull/204>) | same result | test/internals/reply.test.js: reply.removeHeader removes layered headers and 1 more | npx ripcord undo 6860 |
| [#6846 fix: reset lastIndex before testing global/sticky content-type RegExp parsers](<https://github.com/Akashog123/fastify/pull/205>) | same result | test/content-parser.test.js: content-type match - RegExp with global flag | npx ripcord undo 6846 |
| [#6892 fix: recognize constructor-assigned built-in properties as decorator dependencies](<https://github.com/Akashog123/fastify/pull/206>) | same result | test/decorator-instance-properties.test.js: decorateReply accepts built-in reply properties as dependencies and 3 more | npx ripcord undo 6892 |
| [#6889 fix: do not force close in-flight connections on 'idle'](<https://github.com/Akashog123/fastify/pull/207>) | same result | test/close.test.js: does not destroy connections with in-flight requests (default options) and 1 more | npx ripcord undo 6889 |
| [#6483 fix(validation): correctly update falsy values from validator](<https://github.com/Akashog123/fastify/pull/210>) | same result | test/fix-6411.test.js: custom validatorCompiler returning falsy values should update request param | npx ripcord undo 6483 |
| [#6838 fix: normalize method in findRoute](<https://github.com/Akashog123/fastify/pull/212>) | same result | test/find-route.test.js: findRoute should find a route even if method is not uppercased | npx ripcord undo 6838 |
| [#6803 fix: avoid double slash when joining nested prefixes](<https://github.com/Akashog123/fastify/pull/213>) | same result | test/route-prefix.test.js: Prefix with trailing / and nested prefix without leading / | npx ripcord undo 6803 |
| [#6714 fix: ignore duplicate trailer completions](<https://github.com/Akashog123/fastify/pull/214>) | different result | test/reply-trailers.test.js: mixed callback and promise trailers only use the first completion | npx ripcord undo 6714 |
| [#6657 fix: correct isCustomSerializerCompiler flag check](<https://github.com/Akashog123/fastify/pull/215>) | same result | test/internals/schema-controller-perf.test.js: isCustomSerializerCompiler flag is set correctly when only buildSerializer is provided and 1 more | npx ripcord undo 6657 |
| [#6678 fix: error.code not present on some routing errors (#6674)](<https://github.com/Akashog123/fastify/pull/216>) | same result | test/throw.test.js: Fastify should throw on multiple assignment to the same route with array method | npx ripcord undo 6678 |
| [#6669 fix: avoid duplicate closeIdleConnections call on native servers](<https://github.com/Akashog123/fastify/pull/217>) | different result | test/custom-http-server.test.js: Should not make an extra closeIdleConnections call for native servers | npx ripcord undo 6669 |
| [#6676 fix: prevent duplicate res.end in sendTrailer with sync callbacks](<https://github.com/Akashog123/fastify/pull/218>) | same result | test/reply-trailers.test.js: send is called once when multiple trailer callbacks run synchronously | npx ripcord undo 6676 |

</details>

<a id="do-not-pull-these"></a>

## Do not pull these

Do not undo 6866f50c18 Coalesce small chunks as they arrive while reading a request body so the memory retained by a ...: a known flaw comes back, the one this security fix closed (GitHub merged it from a private advisory fork).

Do not undo 028b4ef3bb fix: abort streaming response when handlerTimeout fires after headers sent: a known flaw comes back, GHSA-3qgw-9275-xf8w.

Do not undo 35c3237573 fix(validation): lowercase header names in propertyNames enum/const: a known flaw comes back, the one this security fix closed (GitHub merged it from a private advisory fork).

Do not undo #7343 fix(reply): release stream payloads sent after the http2 stream closed: this change fixed a published flaw, GHSA-7qrp-hgc9-5878 (the commit does not say so; our crew matched it with the advisory).

Do not undo 13d61c5fda Merge commit from fork: a known flaw comes back, the one this security fix closed (GitHub merged it from a private advisory fork).

Do not undo a34c3e530f fix(validation): do not unwrap async validator results: a known flaw comes back, GHSA-667r-xxjv-c9mm.

Do not undo 0c170ca13f fix(validation): compile boolean false request schemas: this change fixed a published flaw, GHSA-hwr6-493r-vm6h (the commit does not say so; our crew matched it with the advisory).

Do not undo 3aa8dfd729 fix(validation): normalize header names in every schema subschema: this change fixed a published flaw, GHSA-9q9j-q6p8-xq58 (the commit does not say so; our crew matched it with the advisory).

Do not undo 9493c0fb71 fix(validation): preserve coerced root values: this change fixed a published flaw, GHSA-w2qp-rph6-63g4 (the commit does not say so; our crew matched it with the advisory).

Do not undo af079bd4c6 fix: disable numeric trustProxy hop-count trust: this change fixed a published flaw, GHSA-3m5p-2c4r-xxw2 (the commit does not say so; our crew matched it with the advisory).

Do not undo 9132a24c55 fix: discard stale responses when the handler timeout fires: a known flaw comes back, the one this security fix closed (GitHub merged it from a private advisory fork).

Do not undo 54af3f2ad6 When an async hook returns \`reply\`, the thenable only resolves once the underlying response stream ...: a known flaw comes back, the one this security fix closed (GitHub merged it from a private advisory fork).

Do not undo #7183 fix(validation): case-normalize header schemas with a registered $id: this change fixed a published flaw, GHSA-5qj4-j8jg-phhx or GHSA-389g-gv7q-r4x8 or GHSA-9q9j-q6p8-xq58 (the commit does not say so; our crew matched it with the advisory).

Do not undo 3ce3ae6752 Merge commit from fork: a known flaw comes back, the one this security fix closed (GitHub merged it from a private advisory fork).

Do not undo 4e1db5bd00 fix: gate host and protocol getters on proxy trust function: a known flaw comes back, GHSA-444r-cwp2-x5xf.

Do not undo eb11156396 Merge commit from fork: a known flaw comes back, the one this security fix closed (GitHub merged it from a private advisory fork).

Do not undo d66ebd121c fix: reject malformed URLs before custom 404 handlers: this change fixed a published flaw, GHSA-p68q-wchp-6fh7 (the commit does not say so; our crew matched it with the advisory).

Do not undo #6965 fix: callNotFound should run not-found preHandler regardless of registration order: a known flaw comes back, GHSA-gm8r-x7h4-fm5r.

Do not undo 67f6c9b32c Merge commit from fork: a known flaw comes back, the one this security fix closed (GitHub merged it from a private advisory fork).

#7367 fix(schema): allow \`false\` as a body content type schema cannot be undone alone. It needs #7388 feat!: normalize body and response schema content type keys undone first.

#7295 fix(content-type): reject malformed parameter sections cannot be undone alone. It needs #7388 feat!: normalize body and response schema content type keys undone first.

#6865 fix: honor quoted-string in Content-Type parameter values cannot be undone alone. It needs #7295 fix(content-type): reject malformed parameter sections undone first.

#6830 fix: use ContentType to detect \`json\` and \`charset\` in reply.send cannot be undone alone. It needs #6865 fix: honor quoted-string in Content-Type parameter values, #7295 fix(content-type): reject malformed parameter sections, #6854 perf: reuse cached content types for response serialization undone first.

## No test would notice

#7357 perf(route): batch route initialization in one preReady listener. Rollback, but no test shows a difference. It is identical to Git’s undo.

#7358 perf: cache the normalized media type on first access. Rollback, but no test shows a difference. It is identical to Git’s undo.

5c1f3935e4 fix(types): add logSerializers to RouteShorthandOptions. Rollback, but no test shows a difference. It is identical to Git’s undo.

#6842 fix(types): allow socket path strings in addresses. Rollback, but no test shows a difference. It is identical to Git’s undo.

#6975 fix(types): restore this context in route shorthand hooks. Rollback, but no test shows a difference. It is identical to Git’s undo.

#6901 fix(types): custom logger instance not assignable to FastifyInstance. Rollback, but no test shows a difference. It is identical to Git’s undo.

#6963 types: restrict route lookup methods. Rollback, but no test shows a difference. It is identical to Git’s undo.

#6888 fix(types): allow explicit http2: false in server options. Rollback, but no test shows a difference. It is identical to Git’s undo.

## 3:40 AM confessions

**What we got wrong**

- #7299 feat!: move the serializerOpts option to schemaController.serializerOptions: the first attempt could not get a clear test result. The second one passed.
- #6929 fix: remove error when HTTP QUERY request has empty body: the first attempt could not get a clear test result. The second attempt failed: 2 lines of the change were still there, first lib/handle-request.js:46. The third one passed.
- #7049 perf: decode string bodies once instead of per chunk: the first attempt failed: 2 lines of the change were still there, first lib/content-type-parser.js:346. The second one passed.
- #7018 perf: avoid redundant request-part reads during validation: the first attempt broke 1 test of #7095, "validate skips the body when the request has no media type". The second one passed.
- and 10 more, listed in the technical details

**What we could not do**

- #7366 perf(reply): reuse payload byte length for HTTP/2 chunking: We could not do it. The required checks did not all pass.
- and 27 more, listed in the technical details

**What we did not check**

- The night ended before their turn (1 change): #6528 fix: remove format placeholder from FST_ERR_CTP_INVALID_MEDIA_TYPE message.
- and 6 more, listed in the technical details

**What was already broken**

- Before we started: 2527 tests in 203 files, lint green.
- Already failing before we started: fastify instance should contains listeningOrigin property (IPv6) (test/fastify-instance.test.js), missing method from http client (test/http-methods/custom-http-methods.test.js).

**Where the time went**

- 5 min waiting for the model server, 7 min waiting for the model server, 6 min waiting for SonarQube, 4 h 55 min on attempts that failed (times may overlap).

We also looked for crashes and excluded files, and found none.

## What the crew learned

#7299 feat!: move the serializerOpts option to schemaController.serializerOptions. Refused: could not get a clear test result. What worked: Restored top-level serializerOpts and removed the nested serializer API and removal error, preserving validator behavior and later content-type normalization.

6866f50c18 Coalesce small chunks as they arrive while reading a request body so the memory retained by a ... Refused: 2 lines of the change were still there, first lib/content-type-parser.js:318. What worked: Removed coalescing only from lib/content-type-parser.js, restoring the exact UTF-8 ternary and direct buffer concatenation while preserving later reader behavior.

#7049 perf: decode string bodies once instead of per chunk. Refused: 2 lines of the change were still there, first lib/content-type-parser.js:346. What worked: Restored incremental UTF-8 string reading and buffer concatenation while adapting tiny-chunk batching and preserving later parser safeguards.

#6929 fix: remove error when HTTP QUERY request has empty body. Refused: 2 lines of the change were still there, first lib/handle-request.js:46. What worked: Restored empty-body QUERY rejection, the shared helper, and the error definition/import/type entry while preserving later work. Only the three allowed files were edited; no conflict markers remain, and nothing was committed.

#7018 perf: avoid redundant request-part reads during validation. Refused: broke 1 test of #7095, "validate skips the body when the request has no media type". What worked: Restored the previous request-part reads and optional validator invocation in \`lib/validation.js\`, preserving Ajv handling and later media-type protections.

#6913 refactor!: remove FSTDEP023 deprecation. Refused: had to edit a test line of later work (test/types/fastify.tst.ts:132). What worked: Restored disableRequestLogging behavior and resolved source conflict markers, preserving later changes and leaving tests and documentation untouched.

#6897 refactor(types)!: remove deprecated FastifyPlugin type. Refused: 2 lines of the change were still there, first fastify.d.ts:69. What worked: Removed both \`http2?: false\` additions and restored the original options-only \`FastifyPlugin\` alias, deprecation comment, import, and export.

#6653 feat: add request.mediaType. Refused: broke 2 tests of #7095, "validate skips a body without a matching content-type schema". What worked: Removed request.mediaType and per-request caching, resolving source conflicts while preserving later schema enforcement, shared caching, and diagnostics.

4e1db5bd00 fix: gate host and protocol getters on proxy trust function. Refused: broke 1 test of #7365, "hostname resolves the trusted host once per read" and 3 of af079bd4c6. What worked: Resolved only lib/request.js, removing trust-result gating while preserving numeric fail-closed behavior, socket safeguards, and single-read optimizations; no conflict markers remain and nothing was committed.

#6953 fix(reply): send stream trailers after the stream actually finishes. Refused: 2 lines of the change were still there, first lib/reply.js:982. What worked: Restored the original trailer helper, comments, and unconditional piping in lib/reply.js while preserving later stream handling; no other files changed or commit created.

#6392 fix(ts): Align routerOptions defaultRoute types with runtime. Refused: had to edit a test line of later work (test/router-options.test.js:851). What worked: Restored explicit router-option types and resolved source conflicts, preserving later typing and validation work; tests and documentation remain untouched.

#6910 refactor!: remove Promise.withResolvers ponyfill. Refused: Failed checks: lint. What worked: Restored PonyPromise calls and the bound-native/fallback ponyfill with its test-internals export, changing only the three allowed files and leaving tests untouched.

#6714 fix: ignore duplicate trailer completions. Refused: broke 3 tests of #6953, "send trailers when payload is stream". What worked: Removed all three guard lines only from \`lib/reply.js\`, preserving later stream handling; no conflict markers remain, and nothing was committed.

## The numbers

SonarQube judged 95 rollbacks and rejected none.

| Outcome | Changes |
| --- | --- |
| ready | 61 |
| needs other undos first | 4 |
| brings back a flaw | 19 |
| no test would notice | 8 |
| gave up | 28 |
| not checked | 5 |

| Fact | Value |
| --- | --- |
| Worked | 6 h 57 min |
| Restarts | no restarts |
| Changes looked at | 125 |
| Left out | 336 |
| Spend | $32.05 estimated. 1 call had no known price and counts with the full amount set aside for it |
| Base | ae312eea4e Tell SonarQube Cloud which folders are source and which are tests |
| Shift | e907b2d0-575d-4aeb-a14e-4ceb73268725 (Akashog123/fastify) |
| SonarQube test | rejected our planted bug, as it should |

<details class="report-technical technical"><summary>Technical details</summary>

### What we got wrong

- af079bd4c6 fix: disable numeric trustProxy hop-count trust: 2026-12-23 09:18: The crew did not report the cost of this call. 2026-12-23 09:18: The model did not answer in 5 min. 2026-12-23 09:18: af079bd4c6 attempt 1: plan could not finish in 5 min 1 s: The model did not answer in 5 min. 2026-12-23 09:18: af079bd4c6 waits 4 min: The model did not answer in 5 min.
- #6913 refactor!: remove FSTDEP023 deprecation: the first attempt had to edit a test line of later work (test/types/fastify.tst.ts:132). The second one passed.
- #6653 feat: add request.mediaType: the first attempt broke 2 tests of #7095, "validate skips a body without a matching content-type schema". The second one passed.
- #6953 fix(reply): send stream trailers after the stream actually finishes: the first attempt failed: 2 lines of the change were still there, first lib/reply.js:982. The second one passed.
- #6910 refactor!: remove Promise.withResolvers ponyfill: 2026-12-23 13:54: SonarQube has not analysed the requested commit. 2026-12-23 13:54: #6910 attempt 2: sonar could not finish in 3 min 2 s: SonarQube has not analysed the requested commit. 2026-12-23 13:54: #6910 waits 4 min: SonarQube has not analysed the requested commit.
- #6889 fix: do not force close in-flight connections on 'idle': 2026-12-23 13:53: SonarQube has not analysed the requested commit. 2026-12-23 13:53: #6889 attempt 1: sonar could not finish in 3 min 2 s: SonarQube has not analysed the requested commit. 2026-12-23 13:53: #6889 waits 4 min: SonarQube has not analysed the requested commit.
- #6714 fix: ignore duplicate trailer completions: the first attempt broke 3 tests of #6953, "send trailers when payload is stream". The second one passed.
- The model server was overloaded once at 11:47. Those changes waited and were tried again.
- 2026-12-23 09:18: The model did not answer in 5 min.
- SonarQube has not analysed the requested commit. Repeated 2 times between 13:53 and 13:54.

### What we could not do

- #7012 perf: reduce content-type parser overhead: No test notices this undo, and Git has no answer to compare it with.
- #6942 fix(content-type): return undefined for invalid media types: Given up after 2 attempts. Each one was refused because 1 line of the change was still there, first lib/content-type.js:214.
- #6932 feat: add \`Reply.prototype.mediaType\`: Given up after 3 attempts. The last one had to edit a test line of later work (test/internals/reply.test.js:38), which the crew may not do.
- #6911 refactor(types)!: remove ResSerializerReply type: Given up after 3 attempts. The last one had to edit a test line of later work (test/types/logger.tst.ts:14 and 1 more), which the crew may not do.
- #6912 refactor!: remove FSTDEP024 deprecation: We could not do it: Conflict markers remain
- #6908 refactor!: remove fstdep022: We could not do it: Conflict markers remain
- #6897 refactor(types)!: remove deprecated FastifyPlugin type: No test notices this undo, and Git has no answer to compare it with.
- #6879 fix: add http method override warning: Given up after 3 attempts. The last one was refused because 4 lines of the change were still there, first fastify.js:882.
- #6881 fix: uncatchable throws in writeHead when using async hook: Given up after 2 attempts. Each one the test file test/reply-error.test.js did not end as it does today.
- #6832 feat: rfc10008 http query method: Given up after 3 attempts. The last one broke 3 tests of #5768, "ensure name and codes of Errors are identical", 2 of #6217, 3 of #5920 and 3 more changes.
- #6831 perf: reduce per-request overhead in the request lifecycle: No test notices this undo, and Git has no answer to compare it with.
- #6580 feat: introduce log controller layer: Given up after 3 attempts. The last one broke 1 test of #7343, "logs an error the released payload emits instead of crashing", 5 of #7381, 33 of #7243 and 3 more changes.
- #6799 fix: clear socket.\_meta after response to prevent keep-alive leaks: Given up after 3 attempts. The last one the test file test/hooks.test.js did not end as it does today.
- #6746 fix: chunk large HTTP/2 buffer replies: Given up after 3 attempts. The last one the test file test/handler-timeout.test.js did not end as it does today.
- #6665 fix(types): allow request.getValidationFunction() to return undefined: No test notices this undo, and Git has no answer to compare it with.
- #6685 fix: use ContentType parser for response schema lookup: Given up after 2 attempts. Each one was refused because 1 line of the change was still there, first lib/schemas.js:4.
- #6613 fix: restore trustProxy function for number and string types, add null check for socketAddr: Given up after 2 attempts. Each one had to edit a test line of later work (test/trust-proxy.test.js:257), which the crew may not do.
- #6589 types: Allow port to be null in request type definition: No test notices this undo, and Git has no answer to compare it with.
- #6521 feat: First-class support for handler-level timeouts: We could not do it: Conflict markers remain
- #6514 fix(types): accept async route hooks in shorthand options: No test notices this undo, and Git has no answer to compare it with.
- #6444 perf: use native WebStream API instead of Readable.fromWeb wrapper: Given up after 3 attempts. The last one was refused because could not trace 1 file (lib/log-controller.js).
- #5732 feat: implement conditional request logging: We could not do it: Conflict markers remain
- #6432 fix(types): require send() payload when Reply type is specified: Given up after 3 attempts. The last one had to edit a test line of later work (test/types/type-provider.tst.ts:482), which the crew may not do.
- #6392 fix(ts): Align routerOptions defaultRoute types with runtime: No test notices this undo, and Git has no answer to compare it with.
- #6420 fix: use JSON.stringify in onBadUrl for proper escaping: No test notices this undo, and Git has no answer to compare it with.
- #6910 refactor!: remove Promise.withResolvers ponyfill: We could not do it. The required checks did not all pass.
- #6810 fix: clear socket.\_meta on reply.hijack() when onTimeout is registered: We could not do it. The required checks did not all pass.

### What we did not check

- This undo changes installed packages (4 changes): #7273 feat!: move the ajv option to schemaController.validatorOptions, #7096 feat: add routerOptions.compile to use find-my-way compiler mode, #6716 feat: add support of onMaxParamLength, #6437 fix: ajv options type validation.
- 171 changes touch no source file and were left out.
- 84 changes are releases, chores or earlier reverts and were left out.
- 22 changes change no test and were left out.
- 7 changes are merge commits and were left out. Their parts were looked at one by one.
- 52 changes are older than the window and were left out.

</details>

## The cards

<details class="card">
<summary>Tested rollback: #7095 feat: reject body content types missing from route schema</summary>

<a id="c-8a92f88724"></a>

8 tests notice it, the other 2,516 give the same result as today.

npx ripcord undo 7095

Tests that notice this undo:

- test/schema-validation.test.js: Accept requests without a body on routes with a content map
- test/schema-validation.test.js: QUERY requests on routes with a content map
- test/schema-validation.test.js: async params validator
- test/schema-validation.test.js: default params validator
- test/schema-validation.test.js: Reject content type if no content type schemas are defined
- and 3 more

#### Read these lines in lib/validation.js, new in this rollback:

<pre><code>438:       // Skip body validation when there is no matching content schema.
439:       const contentType = request.mediaType
440:       if (contentType !== undefined) {
441:         validatorFunction = context&#91;bodySchema&#93;&#91;contentType&#93;</code></pre>

#### Not restored

lib/validation.js:426: const contentSchema = context\[bodySchema\]\[request.mediaType\]

lib/validation.js:427: if (contentSchema) {

lib/validation.js:428: validatorFunction = contentSchema

Left as it is on purpose: docs/Reference/Validation-and-Serialization.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 7 min.

Tirion: sess_036e5a40c97e2e88; 8 tool calls; 1 refused; 1 min; estimated $0.17.

> Tirion's words, not checked by us: "Removed the media-type allowlist and restored skipping unmatched body schemas, editing only the four allowed files without committing. The tricky overlap was preserving later normalization and parser handling; those remain, and no conflict markers remain in the allowed files. Tests could not run because the required Windows sandbox failed to start. Verification remains blocked: the test command could not start because the required Windows sandbox exceeded its environment-value size limit. No tests ran."

**What was checked**

Suite: 2510 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/internals/context.test.js:57, 8 became 7.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 14.

Inspector: no objection.

Git: conflict; conflicts: test/schema-validation.test.js.

Tested at 2026-12-23 07:50.

A new check takes 57 s.

**Where it is**

Internal name: c-8a92f88724.

Repository: Akashog123/fastify. Change: 8a92f88724.

Checks use base: ae312eea4e.

Final commit: 5544aad9d9.

Branch: ripcord/undo-8a92f88724.

Trace id: trace_db34a2e1-5090-4870-b2e7-d9991e750483.

**The change**

Written by Matteo Collina, on main since 2026-12-15 17:52; not released yet.

Not recorded: inspector text.

[Pull request #125](<https://github.com/Akashog123/fastify/pull/125>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7299 feat!: move the serializerOpts option to schemaController.serializerOptions</summary>

<a id="c-60a02dc6f6"></a>

13 tests notice it, the other 2,515 give the same result as today.

npx ripcord undo 7299

Tests that notice this undo:

- test/fastify-instance.test.js: fastify instance throws when the removed serializerOpts option is set
- test/internals/errors.test.js: ensure name and codes of Errors are identical
- test/internals/errors.test.js: Ensure that all errors are in errors.d.ts
- test/internals/errors.test.js: Ensure that all errors are in Errors.md documented
- test/internals/errors.test.js: Ensure that all errors are in Errors.md TOC
- and 8 more

#### Not restored

lib/schema-controller.js:179: \* @param {object} serverOptions the fastify server options

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 5 min: could not get a clear test result.

Attempt 2 passed all checks in 8 min.

Tirion: sess_e92b76d6187246f9, sess_c88e78257bf87d76; 24 tool calls; 4 refused; 3 min; estimated $0.30.

> Tirion's words, not checked by us: "Restored top-level serializerOpts and removed the nested serializer API and removal error, preserving validator behavior and later content-type normalization. Only the eight allowed source files were edited; no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox launch failure. The serialization test command could not start: the required Windows sandbox exceeded its environment-value length limit. No test verdict was obtained."

**What was checked**

Suite: 2515 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/internals/errors.test.js:8, 97 became 96.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 12.

Inspector: no objection.

Git: conflict; conflicts: test/internals/errors.test.js.

Tested at 2026-12-23 07:57.

A new check takes 38 s.

**Where it is**

Internal name: c-60a02dc6f6.

Repository: Akashog123/fastify. Change: 60a02dc6f6.

Checks use base: ae312eea4e.

Final commit: 75905ccff1.

Branch: ripcord/undo-60a02dc6f6.

Trace id: trace_94168412-cad1-4089-81dc-47f66553c9a6.

**The change**

Written by Manuel Spigolon, on main since 2026-12-12 14:07; not released yet.

Not recorded: inspector text.

[Pull request #126](<https://github.com/Akashog123/fastify/pull/126>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7388 feat!: normalize body and response schema content type keys</summary>

<a id="c-823281459d"></a>

18 tests notice it, the other 2,507 give the same result as today.

npx ripcord undo 7388

Tests that notice this undo:

- test/internals/errors.test.js: ensure name and codes of Errors are identical
- test/internals/errors.test.js: Ensure that all errors are in errors.d.ts
- test/internals/errors.test.js: Ensure that all errors are in Errors.md documented
- test/internals/errors.test.js: Ensure that all errors are in Errors.md TOC
- test/internals/errors.test.js: Ensure that non-existing errors are not in errors.d.ts
- and 13 more

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_3f833037d8def61f; 10 tool calls; 2 refused; 1 min; estimated $0.11.

> Tirion's words, not checked by us: "Removed schema-key normalization and its startup checks from only the five allowed files, preserving missing-schema checks, false body schemas, runtime parsing, wildcard fallback, and fail-closed serialization. No conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup error; escalation was also prohibited. The serialization test could not run because the Windows sandbox failed to start; the launch policy also blocked escalation. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2506 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/internals/errors.test.js:8, 97 became 96.

Recounted: test/internals/reply-serialize.test.js:541, 8 became 6.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 9.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 07:57.

A new check takes 45 s.

**Where it is**

Internal name: c-823281459d.

Repository: Akashog123/fastify. Change: 823281459d.

Checks use base: ae312eea4e.

Final commit: 45ee9bdbab.

Branch: ripcord/undo-823281459d.

Trace id: trace_efa3f814-e4d0-4dc2-a6b8-d431a5f82004.

**The change**

Written by Matteo Collina, on main since 2026-12-19 23:19; not released yet.

Not recorded: inspector text.

[Pull request #127](<https://github.com/Akashog123/fastify/pull/127>)

</details>

</details>

<details class="card">
<summary>Cannot be undone alone: #7367 fix(schema): allow \`false\` as a body content type schema</summary>

<a id="c-4412a34ce3"></a>

Undo #7388 first: its tests fail without this change.

Tests that notice this undo:

- test/schema-validation.test.js: Reject a content type explicitly with a \`false\` schema

Blocked by: #7388 feat!: normalize body and response schema content type keys.

Left as it is on purpose: docs/Reference/Validation-and-Serialization.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 3 min: broke 1 test of #7388, "Normalize a body content key mapped to a \`false\` schema".

Attempt 2 failed at the full suite after 4 min: broke 1 test of #7388, "Normalize a body content key mapped to a \`false\` schema".

Tirion: sess_8e4647e3b7899ed1, sess_62a4ea05e4c50418; 17 tool calls; 3 refused; 2 min; estimated $0.24.

> Tirion's words, not checked by us: "Restored the falsy-schema check and removed its comment in lib/schemas.js, preserving later normalization and validation work; no other files changed or commits made. The tricky part was preserving that later work despite expected false-schema test failures; verification could not run because the required sandbox failed to start. The schema test command could not run: the required Windows sandbox failed to start because its request exceeded the environment-value size limit. No test verdict is available."

**What was checked**

Suite: 2517 tests passed; 1 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: test/schema-validation.test.js.

A new check takes 38 s.

**Where it is**

Internal name: c-4412a34ce3.

Repository: Akashog123/fastify. Change: 4412a34ce3.

Checks use base: ae312eea4e.

Final commit: 6e9e354b42.

**The change**

Written by Manuel Spigolon, on main since 2026-12-13 19:25; not released yet.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #7356 perf: keep route contexts on a single hidden class</summary>

<a id="c-854a500a4c"></a>

1 test notices it, the other 2,526 give the same result as today.

npx ripcord undo 7356

Tests that notice this undo:

- test/internals/context.test.js: route contexts share the same shape whatever schemas they declare

Also lost: 1 line from 8a92f88724 feat: reject body content types missing from route schema (#7095).

#### Read these lines in lib/context.js, new in this rollback:

<pre><code>18:   kSchemaBodyMediaTypes</code></pre>

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_4f6c3402c0065219; 9 tool calls; 2 refused; 56 s; estimated $0.06.

> Tirion's words, not checked by us: "Removed the optimization and conflict markers only from lib/context.js, preserving the later media-type import, initialization, and comment; tests remain untouched, and nothing was committed. Verification was blocked by a Windows sandbox startup failure, and Git still marks the file unmerged. The context test command could not start because the Windows sandbox’s generated environment value exceeds the OS length limit; escalation is also blocked by workspace policy. No test verdict is available."

**What was checked**

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: conflict; conflicts: lib/context.js, test/internals/context.test.js.

Tested at 2026-12-23 08:02.

A new check takes 43 s.

**Where it is**

Internal name: c-854a500a4c.

Repository: Akashog123/fastify. Change: 854a500a4c.

Checks use base: ae312eea4e.

Final commit: 4c33e180e8.

Branch: ripcord/undo-854a500a4c.

Trace id: trace_1c775bee-1dbf-4110-9bef-141f43998244.

**The change**

Written by Sihyeon Park, on main since 2026-12-13 16:50; not released yet.

Not recorded: inspector text.

[Pull request #128](<https://github.com/Akashog123/fastify/pull/128>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7097 feat!: enable routerOptions.compile by default</summary>

<a id="c-b7b06cf4ff"></a>

3 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 7097

Tests that notice this undo:

- test/internals/initial-config.test.js: Should not have issues when passing stream options to Pino.js
- test/internals/initial-config.test.js: without options passed to Fastify, initialConfig should expose default values
- test/router-compile.test.js: routerOptions.compile defaults to true

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_be6c6c407bd080ad; 10 tool calls; 3 refused; 1 min; estimated $0.07.

> Tirion's words, not checked by us: "Restored compile defaults to false in the build configuration and all three validator representations, preserving explicit opt-in and unrelated behavior. Only the two allowed files were edited; no conflict markers remain, and nothing was committed. Regeneration was blocked by the command policy, so the validator was updated directly; sandbox startup failure prevented tests from running. The tests could not run because the required Windows sandbox failed to start: its environment request exceeded the size limit. No test verdict was obtained."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 7.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 08:06.

A new check takes 40 s.

**Where it is**

Internal name: c-b7b06cf4ff.

Repository: Akashog123/fastify. Change: b7b06cf4ff.

Checks use base: ae312eea4e.

Final commit: e525c9624a.

Branch: ripcord/undo-b7b06cf4ff.

Trace id: trace_26988179-826b-42f7-a2ef-a1592745aa7e.

**The change**

Written by Matteo Collina, on main since 2026-12-15 23:19; not released yet.

Not recorded: inspector text.

[Pull request #129](<https://github.com/Akashog123/fastify/pull/129>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 6866f50c18 Coalesce small chunks as they arrive while reading a request body so the memory retained by a ...</summary>

<a id="c-6866f50c18"></a>



Known flaw: the one this security fix closed (GitHub merged it from a private advisory fork)

Tests that notice this undo:

- test/content-parser-chunk-memory.test.js: many tiny chunks do not amplify retained memory

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 3 min: 2 lines of the change were still there, first lib/content-type-parser.js:318.

Attempt 2 passed all checks in 5 min.

Tirion: sess_2c5b4432bc003d6c, sess_dd13725c913d10cf; 17 tool calls; 2 refused; 2 min; estimated $0.14.

> Tirion's words, not checked by us: "Removed coalescing only from lib/content-type-parser.js, restoring the exact UTF-8 ternary and direct buffer concatenation while preserving later reader behavior. The conflicting test file remains untouched, and no source conflict markers remain. Verification was blocked by the Windows sandbox startup failure; nothing was committed. Tests could not run: the required Windows sandbox failed to start because its generated environment value exceeded Windows’ length limit. No test verdict is available."

**What was checked**

Suite: 2517 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 4.

Inspector: no objection.

Git: conflict; conflicts: test/content-parser-chunk-memory.test.js.

Tested at 2026-12-23 08:12.

A new check takes 37 s.

**Where it is**

Internal name: c-6866f50c18.

Repository: Akashog123/fastify. Change: 6866f50c18.

Checks use base: ae312eea4e.

Final commit: 4eef3b5a7b.

Branch: ripcord/undo-6866f50c18.

Trace id: trace_e3f87c48-edda-4180-b507-d5ac7f3ca1ac.

**The change**

Written by Matteo Collina, on main since 2026-12-10 14:04; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #131](<https://github.com/Akashog123/fastify/pull/131>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7217 fix: reject a handlerTimeout above the Node.js timer limit</summary>

<a id="c-2ada4bea78"></a>

2 tests notice it, the other 2,525 give the same result as today.

npx ripcord undo 7217

Tests that notice this undo:

- test/handler-timeout.test.js: route-level handlerTimeout rejects values above the Node.js timer limit
- test/handler-timeout.test.js: server-level handlerTimeout rejects values above the Node.js timer limit

Also lost: 1 line from b7b06cf4ff feat!: enable routerOptions.compile by default (#7097).

#### Read these lines in lib/config-validator.js, new in this rollback:

<pre><code>6: const schema11 = {&quot;type&quot;:&quot;object&quot;,&quot;additionalProperties&quot;:false,&quot;properties&quot;:{&quot;connectionTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:0},&quot;keepAliveTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:72000},&quot;forceCloseConnections&quot;:{&quot;oneOf&quot;:&#91;{&quot;type&quot;:&quot;string&quot;,&quot;pattern&quot;:&quot;idle&quot;},{&quot;type&quot;:&quot;boolean&quot;}&#93;},&quot;maxRequestsPerSocket&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:0,&quot;nullable&quot;:true},&quot;requestTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:0},&quot;handlerTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:0},&quot;bodyLimit&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:1048576},&quot;http2&quot;:{&quot;type&quot;:&quot;boolean&quot;},&quot;https&quot;:{&quot;if&quot;:{&quot;not&quot;:{&quot;oneOf&quot;:&#91;{&quot;type&quot;:&quot;boolean&quot;},{&quot;type&quot;:&quot;null&quot;},{&quot;type&quot;:&quot;object&quot;,&quot;additionalProperties&quot;:false,&quot;required&quot;:&#91;&quot;allowHTTP1&quot;&#93;,&quot;properties&quot;:{&quot;allowHTTP1&quot;:{&quot;type&quot;:&quot;boolean&quot;}}}&#93;}},&quot;then&quot;:{&quot;setDefaultValue&quot;:true}},&quot;ignoreTrailingSlash&quot;:{&quot;type&quot;:&quot;boolean&quot;},&quot;ignoreDuplicateSlashes&quot;:{&quot;type&quot;:&quot;boolean&quot;},&quot;onProtoPoisoning&quot;:{&quot;type&quot;:&quot;string&quot;,&quot;default&quot;:&quot;error&quot;},&quot;onConstructorPoisoning&quot;:{&quot;type&quot;:&quot;string&quot;,&quot;default&quot;:&quot;error&quot;},&quot;pluginTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:10000},&quot;requestIdHeader&quot;:{&quot;anyOf&quot;:&#91;{&quot;type&quot;:&quot;boolean&quot;},{&quot;type&quot;:&quot;string&quot;}&#93;,&quot;default&quot;:false},&quot;http2SessionTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:72000},&quot;exposeHeadRoutes&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:true},&quot;routerOptions&quot;:{&quot;type&quot;:&quot;object&quot;,&quot;additionalProperties&quot;:false,&quot;properties&quot;:{&quot;allowUnsafeRegex&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:false},&quot;caseSensitive&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:true},&quot;compile&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:true},&quot;constraints&quot;:{&quot;type&quot;:&quot;object&quot;,&quot;additionalProperties&quot;:{&quot;type&quot;:&quot;object&quot;,&quot;required&quot;:&#91;&quot;name&quot;,&quot;storage&quot;,&quot;validate&quot;,&quot;deriveConstraint&quot;&#93;,&quot;additionalProperties&quot;:true,&quot;properties&quot;:{&quot;name&quot;:{&quot;type&quot;:&quot;string&quot;},&quot;storage&quot;:{},&quot;validate&quot;:{},&quot;deriveConstraint&quot;:{}}}},&quot;ignoreTrailingSlash&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:false},&quot;ignoreDuplicateSlashes&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:false},&quot;maxParamLength&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:100},&quot;useSemicolonDelimiter&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:false}}}}};</code></pre>

#### Not restored

lib/config-validator.js:6: const schema11 = {"type":"object","additionalProperties":false,"properties":{"connectionTimeout":{"type":"integer","default":0},"keepAliveTimeout":{"type":"integer","default":72000},"forceCloseConnections":{"oneOf":\[{"type":"string","pattern":"idle"},{"type":"boolean"}\]},"maxRequestsPerSocket":{"type":"integer","default":0,"nullable":true},"requestTimeout":{"type":"integer","default":0},"handlerTimeout":{"type":"integer","default":0},"bodyLimit":{"type":"integer","default":1048576},"http2":{"type":"boolean"},"https":{"if":{"not":{"oneOf":\[{"type":"boolean"},{"type":"null"},{"type":"object","additionalProperties":false,"required":\["allowHTTP1"\],"properties":{"allowHTTP1":{"type":"boolean"}}}\]}},"then":{"setDefaultValue":true}},"ignoreTrailingSlash":{"type":"boolean"},"ignoreDuplicateSlashes":{"type":"boolean"},"onProtoPoisoning":{"type":"string","default":"error"},"onConstructorPoisoning":{"type":"string","default":"error"},"pluginTimeout":{"type":"integer","default":10000},"requestIdHeader":{"anyOf":\[{"type":"boolean"},{"type":"string"}\],"default":false},"http2SessionTimeout":{"type":"integer","default":72000},"exposeHeadRoutes":{"type":"boolean","default":true},"routerOptions":{"type":"object","additionalProperties":false,"properties":{"allowUnsafeRegex":{"type":"boolean","default":false},"caseSensitive":{"type":"boolean","default":true},"compile":{"type":"boolean","default":false},"constraints":{"type":"object","additionalProperties":{"type":"object","required":\["name","storage","validate","deriveConstraint"\],"additionalProperties":true,"properties":{"name":{"type":"string"},"storage":{},"validate":{},"deriveConstraint":{}}}},"ignoreTrailingSlash":{"type":"boolean","default":false},"ignoreDuplicateSlashes":{"type":"boolean","default":false},"maxParamLength":{"type":"integer","default":100},"useSemicolonDelimiter":{"type":"boolean","default":false}}}}};

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_25d4f26509f9fe82; 9 tool calls; 2 refused; 1 min; estimated $0.11.

> Tirion's words, not checked by us: "Resolved the validator’s conflict markers, removing the timeout maximum while preserving compile: true and existing validation/defaults; the other source reversions were already present. Documents and tests were untouched, and nothing was committed. Verification was blocked by Windows sandbox startup failure, and Git’s index still reports the validator as unmerged. The covering check, node --test "test/handler-timeout.test.js", was attempted after the edit but could not start because the Windows sandbox exceeded its environment-value size limit. No test verdict was obtained."

**What was checked**

Suite: 2517 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 4.

Inspector: no objection.

Git: conflict; conflicts: lib/config-validator.js.

Tested at 2026-12-23 08:10.

A new check takes 34 s.

**Where it is**

Internal name: c-2ada4bea78.

Repository: Akashog123/fastify. Change: 2ada4bea78.

Checks use base: ae312eea4e.

Final commit: 5d2660c68e.

Branch: ripcord/undo-2ada4bea78.

Trace id: trace_414a6b24-b6db-4fbc-ba85-c31618dc1f29.

**The change**

Written by Hassan Abrar, on main since 2026-11-24 16:07; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #130](<https://github.com/Akashog123/fastify/pull/130>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7381 fix(404): route unknown HTTP/2 methods to the not-found handler</summary>

<a id="c-af612e69ae"></a>

3 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 7381

Tests that notice this undo:

- test/http2/unknown-http-method.test.js: encapsulated not-found handler
- test/http2/unknown-http-method.test.js: root not-found handler
- test/http2/unknown-http-method.test.js: http UNKNOWN_METHOD request

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_8033ba51268f9a65; 9 tool calls; 2 refused; 52 s; estimated $0.04.

> Tirion's words, not checked by us: "Removed only the method-list import and unknown-method dispatch from lib/four-oh-four.js, preserving the live 404 context fix, fallback logging, and error response. Tests remain untouched; no conflict markers remain, and nothing was committed. Verification was limited because the Windows sandbox could not start the test command. The regression test could not run: the required Windows sandbox failed before launch because an environment value exceeded the OS size limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 3.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 08:14.

A new check takes 35 s.

**Where it is**

Internal name: c-af612e69ae.

Repository: Akashog123/fastify. Change: af612e69ae.

Checks use base: ae312eea4e.

Final commit: 946652a7c8.

Branch: ripcord/undo-af612e69ae.

Trace id: trace_2f12ffcc-1c90-4cfe-a93c-cdfed206f521.

**The change**

Written by Matteo Collina, on main since 2026-12-18 15:27; not released yet.

Not recorded: inspector text.

[Pull request #132](<https://github.com/Akashog123/fastify/pull/132>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7243 fix(logger): route all internal log lines through LogController</summary>

<a id="c-eb0875825a"></a>

21 tests notice it, the other 2,495 give the same result as today.

Look at this first: it changes 4 lines of the security fix [9132a24c55](<https://github.com/Akashog123/fastify/commit/9132a24c558607a6b1f555c857265dcd01e486b1>) (merged from a private advisory fork). Its tests still pass, but check that the protection is still there.

Look at this first: it changes 1 line of the security fix [99ebcf0b14](<https://github.com/Akashog123/fastify/commit/99ebcf0b14aa159a65ba5a47f653d4bca22dad87>) (GHSA-7qrp-hgc9-5878). Its tests still pass, but check that the protection is still there.

npx ripcord undo 7243

Tests that notice this undo:

- test/internals/logger.test.js: clientError
- test/internals/logger.test.js: fourOhFourFallback
- test/internals/logger.test.js: headersAlreadySent
- test/internals/logger.test.js: headStreamError
- test/internals/logger.test.js: notFoundInNotFoundHandler
- and 16 more

Also lost: 4 lines from 9132a24c55 Merge commit from fork.

Also lost: 1 line from 99ebcf0b14 fix(reply): release stream payloads sent after the http2 stream closed (#7343).

#### Read these lines in lib/reply.js, new in this rollback:

<pre><code>175:       this.log.warn({ err })</code></pre>

#### Read these lines in lib/wrap-thenable.js, new in this rollback:

<pre><code>6:   kTimeoutTimer
36:           reply.log.warn({ err })</code></pre>

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 6 min.

Tirion: sess_c63d9f94478b77b4; 11 tool calls; 2 refused; 1 min; estimated $0.14.

> Tirion's words, not checked by us: "Restored direct logging and removed all conflict markers while preserving later timeout handling and shared stream cleanup, the tricky overlapping changes. Only allowed source files were edited; tests and documents were untouched, and nothing was committed. Tests could not run because the required sandbox failed to start; Git’s index still marks the three resolved files as unmerged. Verification remains blocked: the test command never started because the required Windows sandbox exceeded an environment-value size limit, and the workspace hook prohibited an elevated retry."

**What was checked**

Suite: 2487 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 25.

Inspector: no objection.

Git: conflict; conflicts: lib/hooks.js, lib/reply.js, lib/wrap-thenable.js.

Tested at 2026-12-23 08:17.

A new check takes 38 s.

**Where it is**

Internal name: c-eb0875825a.

Repository: Akashog123/fastify. Change: eb0875825a.

Checks use base: ae312eea4e.

Final commit: b24e6aeb83.

Branch: ripcord/undo-eb0875825a.

Trace id: trace_2db2c289-7389-438a-a0d3-66cb16d22114.

**The change**

Written by Manuel Spigolon, on main since 2026-11-23 18:41; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #133](<https://github.com/Akashog123/fastify/pull/133>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7132 feat!: fail closed when a response content type is not declared in the content map</summary>

<a id="c-585daad3c6"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 7132

Tests that notice this undo:

- test/schema-serialization.test.js: Different content types
- test/schema-serialization.test.js: fails closed when the response content-type is not declared in the content map

Also lost: 2 lines from 81778e138f perf: do not read req.headers in the route handler (#7380).

Also lost: 1 line from 823281459d feat!: normalize body and response schema content type keys (#7388).

#### Read these lines in lib/schemas.js, new in this rollback:

<pre><code>12:   FST&#95;ERR&#95;SCH&#95;CONTENT&#95;INVALID&#95;MEDIA&#95;TYPE</code></pre>

Left as it is on purpose: docs/Reference/Validation-and-Serialization.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_bc5530c6c0a772e7; 8 tool calls; 1 refused; 54 s; estimated $0.10.

> Tirion's words, not checked by us: "Removed fail-closed behavior and conflict markers only in the two allowed files, preserving normalization, validation, wildcard matching, and explicit API errors. The tricky part was retaining later work while restoring JSON.stringify fallback, which can expose unfiltered fields. Verification was blocked by the Windows sandbox startup failure; nothing was committed. The focused serialization test could not run: the required Windows sandbox failed to start because an environment value exceeded the OS limit, and workspace policy blocked unsandboxed execution."

**What was checked**

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 40.

Inspector: no objection.

Git: conflict; conflicts: lib/reply.js, lib/schemas.js.

Tested at 2026-12-23 08:18.

A new check takes 36 s.

**Where it is**

Internal name: c-585daad3c6.

Repository: Akashog123/fastify. Change: 585daad3c6.

Checks use base: ae312eea4e.

Final commit: 6d4ea2800c.

Branch: ripcord/undo-585daad3c6.

Trace id: trace_836999c3-d79a-4348-adcb-69bb316f2263.

**The change**

Written by Matteo Collina, on main since 2026-11-02 14:59; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #134](<https://github.com/Akashog123/fastify/pull/134>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7380 perf: do not read req.headers in the route handler</summary>

<a id="c-81778e138f"></a>

1 test notices it, the other 2,525 give the same result as today.

npx ripcord undo 7380

Tests that notice this undo:

- test/request-headers-lazy.test.js: does not read the request headers for a route that does not use them

Git would write:

fastify.js:695: // the usage of symbol here to prevent any collision on custom header name

lib/content-type.js:105: \* @param {string} headerValue

This rollback has:

lib/content-type.js:105: \* @param {string} headerValue the header value

#### Read these lines in lib/content-type.js, new in this rollback:

<pre><code>105:    &#42; &#64;param {string} headerValue the header value</code></pre>

#### Not restored

fastify.js:695: // the usage of symbol here to prevent any collision on custom header name

lib/content-type.js:105: \* @param {string} headerValue

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 7 min.

Tirion: sess_c5cc7e4486f3085b; 10 tool calls; 2 refused; 1 min; estimated $0.08.

> Tirion's words, not checked by us: "Removed the four targeted optimizations only in the allowed source files, preserving later work and leaving tests and documentation untouched. Coordinated accept-version storage and restoration; no conflict markers remain, and nothing was committed. Verification was blocked because the sandbox could not start, so tests and ESLint did not run. Tests and ESLint could not run: the required Windows sandbox failed to start because an environment value exceeded its size limit, and policy blocked execution without it."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2517 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 6.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 08:25.

A new check takes 44 s.

**Where it is**

Internal name: c-81778e138f.

Repository: Akashog123/fastify. Change: 81778e138f.

Checks use base: ae312eea4e.

Final commit: 31cabd8e36.

Branch: ripcord/undo-81778e138f.

Trace id: trace_bff460a8-249e-4930-8bfa-bd449cbdef54.

**The change**

Written by Gürgün Dayıoğlu, on main since 2026-12-15 20:07; not released yet.

Not recorded: inspector text.

[Pull request #135](<https://github.com/Akashog123/fastify/pull/135>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 028b4ef3bb fix: abort streaming response when handlerTimeout fires after headers sent</summary>

<a id="c-028b4ef3bb"></a>



Known flaw: GHSA-3qgw-9275-xf8w

Tests that notice this undo:

- test/handler-timeout.test.js: HTTP/2 payload still being written when handlerTimeout fires aborts instead of crashing
- test/handler-timeout.test.js: streaming response exceeding handlerTimeout aborts instead of crashing

#### Also removed

This undo also takes out 1 line that is older than the change.

- lib/route.js:579: reply\[kReplyIsError\] = true

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 6 min: broke 2 tests of 7608b413bb, "fallback error handler aborts the response when headers were already sent".

Attempt 2 failed at the full suite after 5 min: broke 2 tests of 7608b413bb, "fallback error handler aborts the response when headers were already sent".

Tirion: sess_fd2d6fb1706b03e1, sess_8d9fecba84f23e71; 24 tool calls; 4 refused; 2 min; estimated $0.22.

> Tirion's words, not checked by us: "Resolved the timeout conflict, preserving later ownership logic and leaving tests untouched; only the two allowed files differ, with no conflict markers remaining. The tricky part was retaining the race handling while removing the abort behavior. Verification was blocked by Windows sandbox startup failure; no commit was made. The timeout tests could not run: the Windows sandbox failed to start because its environment value exceeded the OS limit. No test verdict is available."

**What was checked**

Suite: 2514 tests passed; 2 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: lib/route.js, test/handler-timeout.test.js.

A new check takes 1 min.

**Where it is**

Internal name: c-028b4ef3bb.

Repository: Akashog123/fastify. Change: 028b4ef3bb.

Checks use base: ae312eea4e.

Final commit: 66d3339305.

**The change**

Written by Matteo Collina, on main since 2026-11-02 14:46; first released in v6.0.0-alpha.6.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 35c3237573 fix(validation): lowercase header names in propertyNames enum/const</summary>

<a id="c-35c3237573"></a>



Known flaw: the one this security fix closed (GitHub merged it from a private advisory fork)

Tests that notice this undo:

- test/schema-validation.test.js: header schema propertyNames: enum/const are lowercased inside combinators
- test/schema-validation.test.js: header schema propertyNames: not-const deny-list is lowercased
- test/schema-validation.test.js: header schema propertyNames: not-enum deny-list is lowercased
- test/schema-validation.test.js: header schema with a $ref inside propertyNames emits FSTSEC003 (case-normalization does not reach it)

Left as it is on purpose: docs/Reference/Validation-and-Serialization.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 4 min: 1 line of the change was still there, first lib/validation.js:170.

Attempt 2 failed at the full suite after 5 min: broke 1 test of #7105, "header schema detects a $ref inside propertyNames nested in an array" and 1 of #7273.

Attempt 3 failed at the target checks after 3 min: had to edit a test line of later work (test/schema-validation.test.js: "const { FSTSEC002 } = require('../lib/warnings')" stood here before this change and was not put back.).

Tirion: sess_e9b0f3ffb06dd02c, sess_ceeb9e6804829952, sess_3d9c9d08b5694a9c; 26 tool calls; 5 refused; 4 min; estimated $0.46.

> Tirion's words, not checked by us: "Removed propertyNames-specific lowercasing and FSTSEC003 from only the two allowed source files, preserving existing normalization, FSTSEC002, and the later conditional $id fix. No conflict markers remain, and tests and documentation were untouched; nothing was committed. Verification was blocked by the Windows sandbox startup failure, and the unchanged propertyNames tests are expected to fail after this rollback. The validation test command could not start: the required Windows sandbox exceeded its environment-value size limit, and an escalated retry was prohibited by workspace policy. No..."

**What was checked**

Suite: 2510 tests passed; 2 failed; 2 known red; 6 skipped.

Git: conflict; conflicts: test/schema-validation.test.js.

A new check takes 36 s.

**Where it is**

Internal name: c-35c3237573.

Repository: Akashog123/fastify. Change: 35c3237573.

Checks use base: ae312eea4e.

Final commit: ea00406b76.

**The change**

Written by Matteo Collina, on main since 2026-10-12 13:28; first released in v6.0.0-alpha.5.

Not recorded: SonarQube, inspector, trace, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Do not undo: this change fixed a published flaw: #7343 fix(reply): release stream payloads sent after the http2 stream closed</summary>

<a id="c-99ebcf0b14"></a>

Do not undo: this change fixed a published flaw.

Known flaw: GHSA-7qrp-hgc9-5878 (the commit does not say so; our crew matched it with the advisory)

Tests that notice this undo:

- test/http2/closed-response-payload.test.js: cancels a web stream payload sent after the http2 stream was reset
- test/http2/closed-response-payload.test.js: destroys a stream payload sent after the http2 stream was reset
- test/http2/closed-response-payload.test.js: logs an error the released payload emits instead of crashing

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_e6d56cfcddc279b5; 13 tool calls; 2 refused; 1 min; estimated $0.07.

> Tirion's words, not checked by us: "Removed the closed-HTTP/2 early-release paths and restored inline response cleanup in lib/reply.js, preserving chunked writes and web-stream backpressure. Only that file changed; tests remain untouched, no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup failure; the delicate part was retaining existing cleanup while removing only the added behavior. Tests could not run because the required Windows sandbox failed to start: its environment exceeded the Windows size limit. No test verdict was obtained."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 9.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 08:34.

A new check takes 36 s.

**Where it is**

Internal name: c-99ebcf0b14.

Repository: Akashog123/fastify. Change: 99ebcf0b14.

Checks use base: ae312eea4e.

Final commit: d18d016e49.

Branch: ripcord/undo-99ebcf0b14.

Trace id: trace_be433edc-8285-4cd7-9dcf-bc5da3b49586.

**The change**

Written by lorenzozane, on main since 2026-12-15 02:04; not released yet.

Not recorded: inspector text.

[Pull request #136](<https://github.com/Akashog123/fastify/pull/136>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6929 fix: remove error when HTTP QUERY request has empty body</summary>

<a id="c-bc25b7499a"></a>

9 tests notice it, the other 2,519 give the same result as today.

npx ripcord undo 6929

Tests that notice this undo:

- test/internals/errors.test.js: ensure name and codes of Errors are identical
- test/internals/errors.test.js: Ensure that all errors are in errors.d.ts
- test/internals/errors.test.js: Ensure that all errors are in Errors.md documented
- test/internals/errors.test.js: Ensure that all errors are in Errors.md TOC
- test/internals/errors.test.js: Ensure that non-existing errors are not in errors.d.ts
- and 4 more

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 5 min: could not get a clear test result.

Attempt 2 failed at the source trace after 2 min: 2 lines of the change were still there, first lib/handle-request.js:46.

Attempt 3 passed all checks in 5 min.

Tirion: sess_51326a23fa09f906, sess_742062dc7dbbc727, sess_334c4d2fedba6598; 25 tool calls; 6 refused; 3 min; estimated $0.32.

> Tirion's words, not checked by us: "Restored empty-body QUERY rejection, the shared helper, and the error definition/import/type entry while preserving later work. Only the three allowed files were edited; no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup error, so tests could not run. The covering QUERY tests could not run: the required Windows sandbox failed to start because its environment exceeded Windows’ size limit, and policy blocked unsandboxed recovery."

**What was checked**

Suite: 2520 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/internals/errors.test.js:8, 97 became 98.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 45.

Inspector: no objection.

Git: conflict; conflicts: test/internals/errors.test.js.

Tested at 2026-12-23 08:47.

A new check takes 36 s.

**Where it is**

Internal name: c-bc25b7499a.

Repository: Akashog123/fastify. Change: bc25b7499a.

Checks use base: ae312eea4e.

Final commit: e9cc47a125.

Branch: ripcord/undo-bc25b7499a.

Trace id: trace_ff32b469-d2d8-4954-ab67-b0e35214c240.

**The change**

Written by Livia Medeiros, on main since 2026-09-27 13:05; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #138](<https://github.com/Akashog123/fastify/pull/138>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7049 perf: decode string bodies once instead of per chunk</summary>

<a id="c-e6860c59fc"></a>

1 test notices it, the other 2,524 give the same result as today.

Look at this first: it changes 24 lines of the security fix [6866f50c18](<https://github.com/Akashog123/fastify/commit/6866f50c18db58aed40043ae4870076f2581a840>) (merged from a private advisory fork). Its tests still pass, but check that the protection is still there.

npx ripcord undo 7049

Tests that notice this undo:

- test/content-parser.test.js: string body with invalid UTF-8 is not treated as a content-length mismatch

Also lost: 24 lines from 6866f50c18 Merge commit from fork.

#### Read these lines in lib/content-type-parser.js, new in this rollback:

<pre><code>253: // body one byte per chunk, which makes the reader retain one chunk per byte.
255: // chunks forever, so a body that stays under the byte limit can still exhaust
256: // heap (GHSA-5jx6-q7gq-p2vm). We coalesce batches into strings or Buffers
257: // as they pile up so that the memory retained by a pending body scales
283:   // Completed batches are never coalesced again, avoiding repeated copies.
285:   const stringChunks = &#91;&#93;
314:       stringChunks.push(chunk)
318:     batchLength += asString ? Buffer.byteLength(chunk) : chunk.length
320:     const batch = asString ? stringChunks : body
321:     // Joining decoded strings flattens each batch&#39;s rope without passing strings
322:     // to Buffer.concat or repeatedly copying previously completed batches.
323:     if (batch.length &gt;= RAW&#95;BODY&#95;MAX&#95;CHUNKS &amp;&amp; batchLength / batch.length &lt; RAW&#95;BODY&#95;MAX&#95;AVG&#95;CHUNK&#95;SIZE) {</code></pre><p>and 4 more</p>

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 3 min: 2 lines of the change were still there, first lib/content-type-parser.js:346.

Attempt 2 passed all checks in 5 min.

Tirion: sess_971df2edb66de7d8, sess_88c1855abd46ef09; 21 tool calls; 3 refused; 3 min; estimated $0.24.

> Tirion's words, not checked by us: "Restored incremental UTF-8 string reading and buffer concatenation while adapting tiny-chunk batching and preserving later parser safeguards. The tricky part was retaining memory protection without end-of-body decoding or passing strings to Buffer.concat. Only the allowed file changed, with no conflict markers; tests were blocked by the Windows sandbox startup failure, and nothing was committed. Tests could not run because the required Windows sandbox failed to start: its environment value exceeded the 32,766-character limit. Unsandboxed execution was also blocked by workspace policy."

**What was checked**

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 28.

Inspector: no objection.

Git: conflict; conflicts: lib/content-type-parser.js, test/content-parser.test.js.

Tested at 2026-12-23 08:45.

A new check takes 34 s.

**Where it is**

Internal name: c-e6860c59fc.

Repository: Akashog123/fastify. Change: e6860c59fc.

Checks use base: ae312eea4e.

Final commit: f203bbb8d2.

Branch: ripcord/undo-e6860c59fc.

Trace id: trace_54ad705d-5650-49ad-83e5-9c14f777387a.

**The change**

Written by Gürgün Dayıoğlu, on main since 2026-09-25 21:27; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #137](<https://github.com/Akashog123/fastify/pull/137>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7027 fix: omit response body for 205 and 304 responses</summary>

<a id="c-7cd35164c1"></a>

2 tests notice it, the other 2,525 give the same result as today.

npx ripcord undo 7027

Tests that notice this undo:

- test/reply-code.test.js: code should handle 205
- test/reply-code.test.js: code should handle 304

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_4cb14cbcc874312d; 8 tool calls; 1 refused; 51 s; estimated $0.05.

> Tirion's words, not checked by us: "Removed only the added non-null-payload 205/304 behavior in lib/reply.js, preserving null-payload handling and later work; tests were untouched and no commit was made. Only that file changed, with no conflict markers, but sandbox startup failures prevented reading the historical commit and running tests. The regression check could not run: the required Windows sandbox failed to start because its environment exceeded the size limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2517 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 08:50.

A new check takes 36 s.

**Where it is**

Internal name: c-7cd35164c1.

Repository: Akashog123/fastify. Change: 7cd35164c1.

Checks use base: ae312eea4e.

Final commit: 855b3407d3.

Branch: ripcord/undo-7cd35164c1.

Trace id: trace_db4fa6fc-f08f-43d7-8cd1-8718b52d53d1.

**The change**

Written by Xia Chao, on main since 2026-12-14 15:13; not released yet.

Not recorded: inspector text.

[Pull request #139](<https://github.com/Akashog123/fastify/pull/139>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 13d61c5fda Merge commit from fork</summary>

<a id="c-13d61c5fda"></a>



Known flaw: the one this security fix closed (GitHub merged it from a private advisory fork)

Tests that notice this undo:

- test/http2/plain.test.js: http2 response trailers do not use transfer-encoding

#### Read these lines in lib/reply.js, new in this rollback:

<pre><code>659:       // it is a requirement for trailers to be sent with chunked encoding</code></pre>

#### Not restored

lib/reply.js:609: // it must be chunked for trailer to work

Left as it is on purpose: docs/Reference/Reply.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_91f67a46e2255a12; 16 tool calls; 5 refused; 2 min; estimated $0.07.

> Tirion's words, not checked by us: "Removed the trailer HTTP/2 condition only in lib/reply.js, preserving byte-length handling, HTTP/2 chunking, and all tests. No conflict markers remain, and nothing was committed. Sandbox startup failures blocked tests and verification of the original comment’s exact wording. The HTTP/2 test command could not start: the required Windows sandbox exceeded its environment-size limit. No test verdict is available."

**What was checked**

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: conflict; conflicts: test/http2/plain.test.js.

Tested at 2026-12-23 08:53.

A new check takes 40 s.

**Where it is**

Internal name: c-13d61c5fda.

Repository: Akashog123/fastify. Change: 13d61c5fda.

Checks use base: ae312eea4e.

Final commit: 8b4001622d.

Branch: ripcord/undo-13d61c5fda.

Trace id: trace_c80db6f1-3107-44bf-bca6-4c2ecab87426.

**The change**

Written by Matteo Collina, on main since 2026-09-16 13:01; first released in v6.0.0-alpha.4.

Not recorded: inspector text.

[Pull request #140](<https://github.com/Akashog123/fastify/pull/140>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7018 perf: avoid redundant request-part reads during validation</summary>

<a id="c-d266f833f2"></a>

9 tests notice it, the other 2,517 give the same result as today.

npx ripcord undo 7018

Tests that notice this undo:

- test/internals/validation.test.js: validate reads only the validated body once (async)
- test/internals/validation.test.js: validate reads only the validated body once (sync)
- test/internals/validation.test.js: validate reads only the validated headers once (async)
- test/internals/validation.test.js: validate reads only the validated headers once (sync)
- test/internals/validation.test.js: validate reads only the validated params once (async)
- and 4 more

#### Read these lines in lib/validation.js, new in this rollback:

<pre><code>437:     let skipBodyValidation = false
447:         skipBodyValidation = true
450:     const body = skipBodyValidation ? false : validateParam(validatorFunction, request, &#39;body&#39;)</code></pre>

#### Also removed

This undo also takes out 1 line that is older than the change.

The inspector saw it and had no objection.

- lib/validation.js:449: const body = validateParam(validatorFunction, request, 'body')

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 3 min: broke 1 test of #7095, "validate skips the body when the request has no media type".

Attempt 2 passed all checks in 4 min.

Tirion: sess_7b12c79498c050b6, sess_a30412d297ff9bf7; 18 tool calls; 4 refused; 2 min; estimated $0.15.

> Tirion's words, not checked by us: "Restored the previous request-part reads and optional validator invocation in \`lib/validation.js\`, preserving Ajv handling and later media-type protections. The tricky missing-media-type case now explicitly skips body validation at the call site. Only the allowed file changed, no conflict markers remain, and nothing was committed; tests could not run because the Windows sandbox failed to start. Verification remains blocked: the test command could not start because the required Windows sandbox exceeded its environment-value length limit. No test verdict is available."

**What was checked**

Suite: 2509 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 8.

Inspector: no objection.

Git: conflict; conflicts: test/internals/validation.test.js.

Tested at 2026-12-23 08:56.

A new check takes 40 s.

**Where it is**

Internal name: c-d266f833f2.

Repository: Akashog123/fastify. Change: d266f833f2.

Checks use base: ae312eea4e.

Final commit: c9a677114b.

Branch: ripcord/undo-d266f833f2.

Trace id: trace_d02f81d0-de74-473a-9023-51240a917d9f.

**The change**

Written by Gürgün Dayıoğlu, on main since 2026-09-11 14:18; first released in v6.0.0-alpha.4.

Not recorded: inspector text.

[Pull request #141](<https://github.com/Akashog123/fastify/pull/141>)

</details>

</details>

<details class="card">
<summary>We could not do it: #7366 perf(reply): reuse payload byte length for HTTP/2 chunking</summary>

<a id="c-cb07046b8a"></a>

The required checks did not all pass.

No test is recorded as noticing this undo.

Git would write:

lib/reply.js:762: if (!contentLength ||

lib/reply.js:763: (req.raw.method !== 'HEAD' &&

lib/reply.js:764: Number(contentLength) !== Buffer.byteLength(payload)

lib/reply.js:765: )

lib/reply.js:766: ) {

This rollback has:

lib/reply.js:762: if (!contentLength || (req.raw.method !== 'HEAD' && Number(contentLength) !== Buffer.byteLength(payload))) {

#### Read these lines in lib/reply.js, new in this rollback:

<pre><code>762:     if (!contentLength &#124;&#124; (req.raw.method !== &#39;HEAD&#39; &amp;&amp; Number(contentLength) !== Buffer.byteLength(payload))) {</code></pre>

#### Not restored

lib/reply.js:749: if (!contentLength ||

lib/reply.js:750: (req.raw.method !== 'HEAD' &&

lib/reply.js:751: Number(contentLength) !== Buffer.byteLength(payload)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_4dcf14c56200eb30; 14 tool calls; 4 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Removed the byte-length caching only in lib/reply.js, preserving HTTP/2 chunking, trailers, HEAD behavior, and surrounding later work; tests were untouched and nothing was committed. No conflict markers remain, but verification was blocked because the Windows sandbox could not start. The HTTP/2 test command was attempted but never ran: the required Windows sandbox failed to start because an environment value exceeded the OS length limit. Test results remain unverified."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 5.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 08:57.

A new check takes 37 s.

**Where it is**

Internal name: c-cb07046b8a.

Repository: Akashog123/fastify. Change: cb07046b8a.

Checks use base: ae312eea4e.

Final commit: 6b5b55fddb.

Branch: ripcord/undo-cb07046b8a.

Trace id: trace_0a3e9843-7a48-4ce5-9661-a5a503f761db.

**The change**

Written by Matteo Collina, on main since 2026-12-13 17:02; not released yet.

Not recorded: inspector text.

[Pull request #142](<https://github.com/Akashog123/fastify/pull/142>)

</details>

</details>

<details class="card">
<summary>We could not do it: #7012 perf: reduce content-type parser overhead</summary>

<a id="c-d1dd8902ad"></a>

No test notices this undo, and Git has no answer to compare it with.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_24ce87d147d78dae; 9 tool calls; 2 refused; 54 s; estimated $0.06.

> Tirion's words, not checked by us: "Removed the media-type fallback cache insertion and restored resource.bind(onDone), changing only lib/content-type-parser.js. Preserved malformed-parameter validation, all tests, and reader safeguards; no JavaScript conflict markers remain. Verification was blocked by a Windows sandbox startup error, and nothing was committed. The test command could not start because the Windows sandbox environment exceeded its size limit; no test verdict was obtained."

**What was checked**

Suite: 2517 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: conflict; conflicts: test/custom-parser.4.test.js.

Tested at 2026-12-23 09:01.

A new check takes 35 s.

**Where it is**

Internal name: c-d1dd8902ad.

Repository: Akashog123/fastify. Change: d1dd8902ad.

Checks use base: ae312eea4e.

Final commit: be58e5c9b8.

Branch: ripcord/undo-d1dd8902ad.

Trace id: trace_b5e7b4a7-5304-4f3e-8b72-04a69cbb22c4.

**The change**

Written by Gürgün Dayıoğlu, on main since 2026-09-09 01:55; first released in v6.0.0-alpha.4.

Not recorded: inspector text.

[Pull request #143](<https://github.com/Akashog123/fastify/pull/143>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: a34c3e530f fix(validation): do not unwrap async validator results</summary>

<a id="c-a34c3e530f"></a>



Known flaw: GHSA-667r-xxjv-c9mm

Tests that notice this undo:

- test/schema-special-usage.test.js: async validation result must not be treated as an error (error collision)
- test/schema-special-usage.test.js: async validation result must not replace the request body (value collision)

#### Read these lines in lib/validation.js, new in this rollback:

<pre><code>395:       .then(res =&gt; answer(res))</code></pre>

#### Not restored

lib/validation.js:309: .then((res) => { return answer(res) })

Left as it is on purpose: docs/Reference/Validation-and-Serialization.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_61629d4af66ab682; 9 tool calls; 2 refused; 1 min; estimated $0.08.

> Tirion's words, not checked by us: "Changed only lib/validation.js to restore answer(res), preserving false-result errors and later validation work; no conflict markers remain. Tests and documentation were untouched, and nothing was committed. This deliberately reintroduces payload collisions; verification was blocked by the Windows sandbox failing to launch. The test command could not run: the required Windows sandbox failed before launch because its request exceeded the environment-value limit, and policy blocked unsandboxed recovery. No test verdict is available."

**What was checked**

Suite: 2517 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: conflict; conflicts: test/schema-special-usage.test.js.

Tested at 2026-12-23 09:01.

A new check takes 35 s.

**Where it is**

Internal name: c-a34c3e530f.

Repository: Akashog123/fastify. Change: a34c3e530f.

Checks use base: ae312eea4e.

Final commit: 7cd665e592.

Branch: ripcord/undo-a34c3e530f.

Trace id: trace_41a32b29-11b4-4480-b007-8ab826229657.

**The change**

Written by Matteo Collina, on main since 2026-09-04 03:04; first released in v6.0.0-alpha.3.

Not recorded: inspector text.

[Pull request #144](<https://github.com/Akashog123/fastify/pull/144>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7365 perf(request): resolve the host once per hostname lookup</summary>

<a id="c-21c4f7d9e9"></a>

1 test notices it, the other 2,526 give the same result as today.

npx ripcord undo 7365

Tests that notice this undo:

- test/internals/request.test.js: hostname resolves the trusted host once per read

Git would write:

lib/request.js:257: // Check for IPV6 Host

This rollback has: nothing.

#### Not restored

lib/request.js:257: // Check for IPV6 Host

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_295c481f363cb90b; 8 tool calls; 2 refused; 50 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored repeated \`this.host\` accesses, IPv6 handling, and \`split(':', 1)\[0\]\` parsing in \`lib/request.js\`; no other files changed, and nothing was committed. Verification was blocked by a Windows sandbox startup error, so the unchanged tests could not run. The request tests could not start because the Windows sandbox environment exceeded its size limit; policy also blocked an elevated retry. No test verdict is available."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 3.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 09:05.

A new check takes 36 s.

**Where it is**

Internal name: c-21c4f7d9e9.

Repository: Akashog123/fastify. Change: 21c4f7d9e9.

Checks use base: ae312eea4e.

Final commit: b6b2913309.

Branch: ripcord/undo-21c4f7d9e9.

Trace id: trace_9e73930a-a688-4117-8a35-1ce56e89f857.

**The change**

Written by Matteo Collina, on main since 2026-12-13 16:57; not released yet.

Not recorded: inspector text.

[Pull request #146](<https://github.com/Akashog123/fastify/pull/146>)

</details>

</details>

<details class="card">
<summary>Do not undo: this change fixed a published flaw: 0c170ca13f fix(validation): compile boolean false request schemas</summary>

<a id="c-0c170ca13f"></a>

Do not undo: this change fixed a published flaw.

Known flaw: GHSA-hwr6-493r-vm6h (the commit does not say so; our crew matched it with the advisory)

Tests that notice this undo:

- test/schema-feature.test.js: Boolean false request schema via the query alias rejects every request
- test/schema-feature.test.js: Boolean false request schemas reject every request and no handler executes
- test/schema-feature.test.js: Custom validator compiler receives the literal boolean false schema
- test/schema-feature.test.js: Default validator compiler is initialized for a route whose only schema is false
- test/schema-feature.test.js: FSTWRN001 is emitted only for explicitly undefined schemas, not boolean false
- and 2 more

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_7b942e3b260fe9a8; 11 tool calls; 2 refused; 1 min; estimated $0.08.

> Tirion's words, not checked by us: "Resolved the source conflict, restoring truthiness-based schema selection while preserving later header protections and independent validation behavior; no conflict markers remain. The tricky part was retaining the conditional \`$id\` removal and both security warnings. Tests could not run because the required sandbox failed to start; nothing was committed. The covering test command, node --test "test/schema-feature.test.js", was attempted but could not start: the required Windows sandbox exceeded its environment-value size limit. No test verdict is available."

**What was checked**

Suite: 2512 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 12.

Inspector: no objection.

Git: conflict; conflicts: lib/validation.js.

Tested at 2026-12-23 09:05.

A new check takes 36 s.

**Where it is**

Internal name: c-0c170ca13f.

Repository: Akashog123/fastify. Change: 0c170ca13f.

Checks use base: ae312eea4e.

Final commit: 4a0715ff7d.

Branch: ripcord/undo-0c170ca13f.

Trace id: trace_a6e147ad-cc7c-4a0f-8152-d56ba94c1f52.

**The change**

Written by Matteo Collina, on main since 2026-09-04 03:01; first released in v6.0.0-alpha.3.

Not recorded: inspector text.

[Pull request #145](<https://github.com/Akashog123/fastify/pull/145>)

</details>

</details>

<details class="card">
<summary>Do not undo: this change fixed a published flaw: 3aa8dfd729 fix(validation): normalize header names in every schema subschema</summary>

<a id="c-3aa8dfd729"></a>

Do not undo: this change fixed a published flaw.

Known flaw: GHSA-9q9j-q6p8-xq58 (the commit does not say so; our crew matched it with the advisory)

No test is recorded as noticing this undo.

Also lost: 1 line from 0c170ca13f fix(validation): compile boolean false request schemas.

Also lost: 8 lines from 35c3237573 Merge commit from fork.

#### Read these lines in lib/validation.js, new in this rollback:

<pre><code>65: // Traverse subschemas only to normalize propertyNames enum/const constraints.
66: // Property keys, required names and dependency keywords are left unchanged here.
71: function normalizeHeaderPropertyNames (schema, insidePropertyNames = false) {
73:     return schema.map(item =&gt; normalizeHeaderPropertyNames(item, insidePropertyNames))
85:       // Carry only the propertyNames context through subschema containers.
100:         result&#91;key&#93; = normalizeHeaderPropertyNames(value, insidePropertyNames)
103:         result&#91;key&#93; = normalizeHeaderPropertyNames(value, true)
105:       // Preserve every map key; visit values only for propertyNames constraints.
113:       case &#39;properties&#39;:
114:       case &#39;dependencies&#39;:
115:       case &#39;dependentSchemas&#39;:
125:           normalized&#91;k&#93; = normalizeHeaderPropertyNames(value&#91;k&#93;, insidePropertyNames)</code></pre><p>and 11 more</p>

#### Not restored

lib/validation.js:16: const { FSTWRN001 } = require('./warnings')

lib/validation.js:73: const headersSchemaLowerCase = {}

lib/validation.js:74: Object.keys(headers).forEach(k => { headersSchemaLowerCase\[k\] = headers\[k\] })

lib/validation.js:80: Object.keys(headers.properties).forEach(k => {

lib/validation.js:81: headersSchemaLowerCase.properties\[k.toLowerCase()\] = headers.properties\[k\]

Left as it is on purpose: docs/Reference/Warnings.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 4 min: 35 lines of the change were still there, first lib/validation.js:68.

Attempt 2 failed at the full suite after 6 min: broke 1 test of 3cbe65c788, "header schema detects an external $ref nested in an array" and 2 of #7183.

Attempt 3 failed at the source trace after 7 min: 57 lines of the change were still there, first lib/validation.js:72.

Tirion: sess_3f5ea2efb76d61bc, sess_431b97d87487e560, sess_7f1aef854dea497f; 36 tool calls; 6 refused; 7 min; estimated $0.70.

> Tirion's words, not checked by us: "Restored shallow header normalization while preserving later propertyNames, reference-resolution, boolean-schema, and validation handling. The difficult overlap was retaining FSTSEC002 without retaining recursive name normalization. Only the two allowed files changed, conflict markers are gone, and no commit was made; tests and lint were blocked by the Windows sandbox startup failure. Tests and lint could not run because the required Windows sandbox failed to start; an escalated retry was also blocked by workspace policy."

**What was checked**

Trace: 57 lines of the original source change left.

Git: conflict; conflicts: lib/validation.js, lib/warnings.js, test/schema-validation.test.js.

**Where it is**

Internal name: c-3aa8dfd729.

Repository: Akashog123/fastify. Change: 3aa8dfd729.

Checks use base: ae312eea4e.

Final commit: e662c6c1f8.

**The change**

Written by Matteo Collina, on main since 2026-09-03 22:23; first released in v6.0.0-alpha.3.

Not recorded: SonarQube, suite, inspector, branch, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #7357 perf(route): batch route initialization in one preReady listener</summary>

<a id="c-4533d76f7a"></a>

It is identical to Git’s undo.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_27079600cc88631b; 10 tool calls; 2 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Removed the shared queue and restored individual \`avvio.once('preReady', ...)\` listeners, changing only the three allowed files while preserving initialization bodies and tests. No conflict markers remain; verification was blocked by a sandbox startup failure, and nothing was committed. The covering test command, \`node --test "test/route.1.test.js"\`, could not start because the required Windows sandbox exceeded an environment-value size limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 9.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 09:09.

A new check takes 34 s.

**Where it is**

Internal name: c-4533d76f7a.

Repository: Akashog123/fastify. Change: 4533d76f7a.

Checks use base: ae312eea4e.

Final commit: e532577150.

Branch: ripcord/undo-4533d76f7a.

Trace id: trace_7be68ecc-3749-4d9c-8e70-c01fd1cadc2f.

**The change**

Written by Matteo Collina, on main since 2026-12-13 16:27; not released yet.

Not recorded: inspector text.

[Pull request #147](<https://github.com/Akashog123/fastify/pull/147>)

</details>

</details>

<details class="card">
<summary>Do not undo: this change fixed a published flaw: 9493c0fb71 fix(validation): preserve coerced root values</summary>

<a id="c-9493c0fb71"></a>

Do not undo: this change fixed a published flaw.

Known flaw: GHSA-w2qp-rph6-63g4 (the commit does not say so; our crew matched it with the advisory)

Tests that notice this undo:

- test/fix-root-primitive-coercion.test.js: root primitive values coerced by Ajv are assigned to the request

Also lost: 1 line from d266f833f2 perf: avoid redundant request-part reads during validation (#7018).

#### Not restored

lib/validation.js:123: ret = validatorFunction?.(isUndefined ? null : request\[paramName\])

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_378293611b44cf9e; 12 tool calls; 2 refused; 1 min; estimated $0.07.

> Tirion's words, not checked by us: "Changed only lib/validation.js to remove Ajv’s parent context, preserving cached-value validation, media-type protections, and independent async/compiler work. All conflict markers are gone; nothing was committed. Verification was blocked by a Windows sandbox startup error, so tests and lint could not run. Tests and lint could not run because the required Windows sandbox failed to start: its generated environment value exceeded Windows’ 32,766-character limit."

**What was checked**

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: conflict; conflicts: lib/validation.js.

Tested at 2026-12-23 09:12.

A new check takes 35 s.

**Where it is**

Internal name: c-9493c0fb71.

Repository: Akashog123/fastify. Change: 9493c0fb71.

Checks use base: ae312eea4e.

Final commit: f8db06b880.

Branch: ripcord/undo-9493c0fb71.

Trace id: trace_bfbc9bbd-ede3-4645-8f8d-fe9dec384405.

**The change**

Written by Matteo Collina, on main since 2026-08-19 01:12; first released in v6.0.0-alpha.2.

Not recorded: inspector text.

[Pull request #148](<https://github.com/Akashog123/fastify/pull/148>)

</details>

</details>

<details class="card">
<summary>Do not undo: this change fixed a published flaw: af079bd4c6 fix: disable numeric trustProxy hop-count trust</summary>

<a id="c-af079bd4c6"></a>

Do not undo: this change fixed a published flaw.

Known flaw: GHSA-3m5p-2c4r-xxw2 (the commit does not say so; our crew matched it with the advisory)

Tests that notice this undo:

- test/trust-proxy.test.js: trust proxy number ignores forwarded headers
- test/trust-proxy.test.js: trust proxy with number and null socket remoteAddress ignores forwarded headers
- test/trust-proxy.test.js: trust proxy with number and undefined socket remoteAddress ignores forwarded headers

Left as it is on purpose: docs/Reference/Server.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 14 min.

Tirion: sess_b2d99327bd539f35; 10 tool calls; 3 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Resolved the type conflict, restoring numeric trustProxy while preserving later schema-controller and validator work; only allowed files differ, with no conflict markers. This restores the direct-origin forwarded-header spoofing risk. Verification was blocked by the Windows sandbox startup failure; tests were untouched and nothing was committed. The trust-proxy tests could not run: the Windows sandbox failed before Node started because its request exceeded the environment-value size limit. No test verdict is available."

**What was checked**

Suite: 2519 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/trust-proxy.test.js:110, 5 became 8.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 23.

Inspector: no objection.

Git: conflict; conflicts: fastify.d.ts.

Tested at 2026-12-23 09:26.

A new check takes 46 s.

**Where it is**

Internal name: c-af079bd4c6.

Repository: Akashog123/fastify. Change: af079bd4c6.

Checks use base: ae312eea4e.

Final commit: 41a6c4b468.

Branch: ripcord/undo-af079bd4c6.

Trace id: trace_c7655110-04be-4948-bacd-3d0775e2fa02.

**The change**

Written by Matteo Collina, on main since 2026-08-19 00:49; first released in v6.0.0-alpha.2.

Not recorded: inspector text.

[Pull request #150](<https://github.com/Akashog123/fastify/pull/150>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #7358 perf: cache the normalized media type on first access</summary>

<a id="c-ae078e91ae"></a>

It is identical to Git’s undo.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_8dd6471201d3c3d3; 9 tool calls; 2 refused; 58 s; estimated $0.04.

> Tirion's words, not checked by us: "Removed only the private media-type field and memoization in lib/content-type.js, preserving validation, parsing, and the other caches. No conflict markers remain; no commit was made. Verification was blocked by a Windows sandbox startup error, so tests could not run. Tests could not run because the required Windows sandbox failed to start: its environment request exceeded the Windows size limit."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 09:21.

A new check takes 47 s.

**Where it is**

Internal name: c-ae078e91ae.

Repository: Akashog123/fastify. Change: ae078e91ae.

Checks use base: ae312eea4e.

Final commit: 91967db58f.

Branch: ripcord/undo-ae078e91ae.

Trace id: trace_e3efdfb8-db5b-4bab-983c-54d0873aae41.

**The change**

Written by Matteo Collina, on main since 2026-12-13 16:20; not released yet.

Not recorded: inspector text.

[Pull request #149](<https://github.com/Akashog123/fastify/pull/149>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6942 fix(content-type): return undefined for invalid media types</summary>

<a id="c-15c2fb1933"></a>

Given up after 2 attempts. Each one was refused because 1 line of the change was still there, first lib/content-type.js:214.

No test is recorded as noticing this undo.

#### Not restored

lib/content-type.js:186: get mediaType () { return \`${this.#type}/${this.#subtype}\` }

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 1 min: 1 line of the change was still there, first lib/content-type.js:214.

Attempt 2 failed at the source trace after 2 min: 1 line of the change was still there, first lib/content-type.js:214.

Tirion: sess_86cea7907f36e7e4, sess_f3ebfbcabe3c2f06; 15 tool calls; 3 refused; 2 min; estimated $0.09.

> Tirion's words, not checked by us: "Removed the validity guard and conflict markers, preserving lazy mediaType caching, parsing, and shared-cache changes in the sole allowed file. The tricky part was restoring prior behavior without discarding later caching work. Tests could not run because the required Windows sandbox failed to start; nothing was committed. Verification remains blocked: the required Windows sandbox cannot start because its request exceeds the environment-value size limit, so the content-type tests did not run."

**What was checked**

Trace: 1 line of the original source change left.

Git: conflict; conflicts: lib/content-type.js.

**Where it is**

Internal name: c-15c2fb1933.

Repository: Akashog123/fastify. Change: 15c2fb1933.

Checks use base: ae312eea4e.

Final commit: 26211404cd.

**The change**

Written by Jean Michelet, on main since 2026-08-13 21:02; first released in v6.0.0-alpha.1.

Not recorded: SonarQube, suite, inspector, branch, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>We could not do it: #6932 feat: add \`Reply.prototype.mediaType\`</summary>

<a id="c-eaff726a68"></a>

Given up after 3 attempts. The last one had to edit a test line of later work (test/internals/reply.test.js:38), which the crew may not do.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the target checks after 3 min: had to edit a test line of later work (test/internals/reply.test.js:38).

Attempt 2 failed at the target checks after 3 min: had to edit a test line of later work (test/internals/reply.test.js:52).

Attempt 3 failed at the target checks after 4 min: had to edit a test line of later work (test/internals/reply.test.js:38).

Tirion: sess_3d35bbe3acb12c61, sess_f660c2e1ab9776bf, sess_00676edfda395002; 26 tool calls; 6 refused; 3 min; estimated $0.42.

> Tirion's words, not checked by us: "Removed the mediaType getter and conflict markers from lib/reply.js, preserving ContentType normalization, serialization, and unrelated header handling. Tests and documentation were untouched; nothing was committed. Verification was blocked by the Windows sandbox launch failure, and a pre-existing test conflict remains outside the allowed file. The focused reply tests could not run: the required Windows sandbox failed to launch because an environment value exceeded its size limit, and elevated execution was denied."

**What was checked**

Git: conflict; conflicts: lib/reply.js, test/internals/reply.test.js, test/reply-media-type.test.js.

**Where it is**

Internal name: c-eaff726a68.

Repository: Akashog123/fastify. Change: eaff726a68.

Checks use base: ae312eea4e.

**The change**

Written by Livia Medeiros, on main since 2026-08-13 21:02; first released in v6.0.0-alpha.1.

Not recorded: SonarQube, suite, inspector, trace, branch, final commit, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 9132a24c55 fix: discard stale responses when the handler timeout fires</summary>

<a id="c-9132a24c55"></a>



Known flaw: the one this security fix closed (GitHub merged it from a private advisory fork)

Tests that notice this undo:

- test/handler-timeout.test.js: handlerTimeout discards a callback onSend hook chain still pending
- test/handler-timeout.test.js: handlerTimeout discards a callback preSerialization hook chain completing after the response
- test/handler-timeout.test.js: handlerTimeout discards a lifecycle error raised while the onError hooks of the timeout run
- test/handler-timeout.test.js: handlerTimeout discards an async onSend hook chain still pending
- test/handler-timeout.test.js: handlerTimeout discards an onSend hook chain that fails after the timeout fired
- and 8 more

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_0cb16222aa1779e6; 11 tool calls; 3 refused; 2 min; estimated $0.08.

> Tirion's words, not checked by us: "Removed the specified stale-response checks and discard helper, preserving handler timeout support and unrelated code; only the five allowed source files were changed, with no conflict markers or commit. Verification was blocked by a Windows sandbox startup failure, so I cannot claim passing tests. The timeout test command was attempted but never started: the Windows sandbox request exceeded its environment-size limit, and escalation was denied. Test verification remains blocked."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2504 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 4.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 09:32.

A new check takes 36 s.

**Where it is**

Internal name: c-9132a24c55.

Repository: Akashog123/fastify. Change: 9132a24c55.

Checks use base: ae312eea4e.

Final commit: b236d50146.

Branch: ripcord/undo-9132a24c55.

Trace id: trace_73e11f0a-3af8-4d6d-96b9-8ff52b8364a5.

**The change**

Written by Matteo Collina, on main since 2026-12-11 16:26; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #151](<https://github.com/Akashog123/fastify/pull/151>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6911 refactor(types)!: remove ResSerializerReply type</summary>

<a id="c-2808d207d9"></a>

Given up after 3 attempts. The last one had to edit a test line of later work (test/types/logger.tst.ts:14 and 1 more), which the crew may not do.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the target checks after 2 min: had to edit a test line of later work (test/types/logger.tst.ts:14 and 1 more).

Attempt 2 failed at the full suite after 5 min: Failed checks: lint.

Attempt 3 failed at the target checks after 3 min: had to edit a test line of later work (test/types/logger.tst.ts:14 and 1 more).

Tirion: sess_14ac0f7e22f08c53, sess_d7ebf4709aba158f, sess_100a7abb61e2f771; 31 tool calls; 9 refused; 4 min; estimated $0.19.

> Tirion's words, not checked by us: "Restored ResSerializerReply with required statusCode and wired it into the response serializer, preserving LogController and requestCompleted typing. Only types/logger.d.ts changed; tests remain untouched and no conflict markers remain. Verification was blocked by a Windows sandbox startup failure; nothing was committed. Lint could not run: the Windows sandbox failed to start because its environment value exceeded the 32,766-character limit. Unsandboxed execution was also denied by workspace policy."

**What was checked**

Suite: 2519 tests passed; 0 failed; 2 known red; 6 skipped.

Git: conflict; conflicts: test/types/logger.tst.ts.

A new check takes 37 s.

**Where it is**

Internal name: c-2808d207d9.

Repository: Akashog123/fastify. Change: 2808d207d9.

Checks use base: ae312eea4e.

Final commit: 0cd253a667.

**The change**

Written by Jean Michelet, on main since 2026-08-11 13:50; first released in v6.0.0-alpha.0.

Not recorded: SonarQube, inspector, trace, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6909 refactor!: remove FSTDEP025</summary>

<a id="c-bd3e246de0"></a>

10 tests notice it, the other 2,517 give the same result as today.

Look at this first: it changes 1 line of the security fix [35c3237573](<https://github.com/Akashog123/fastify/commit/35c32375731c111439682b2f9e6e0baed2694269>) (merged from a private advisory fork). Its tests still pass, but check that the protection is still there.

npx ripcord undo 6909

Tests that notice this undo:

- test/http-methods/custom-http-methods.test.js: addHttpMethod rejects an implicit override of an existing method
- test/internals/errors.test.js: ensure name and codes of Errors are identical
- test/internals/errors.test.js: Ensure that all errors are in errors.d.ts
- test/internals/errors.test.js: Ensure that all errors are in Errors.md documented
- test/internals/errors.test.js: Ensure that all errors are in Errors.md TOC
- and 5 more

Also lost: 1 line from 35c3237573 Merge commit from fork.

#### Read these lines in lib/warnings.js, new in this rollback:

<pre><code>65:   FSTSEC003,</code></pre>

Left as it is on purpose: docs/Reference/Warnings.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 6 min.

Tirion: sess_7e46bc7bfa965f38; 6 tool calls; 1 refused; 1 min; estimated $0.08.

> Tirion's words, not checked by us: "Resolved the warning conflict by restoring FSTDEP025 alongside FSTSEC002 and FSTSEC003, preserving later errors and explicit override behavior. Only lib/warnings.js needed editing; no commit was made. Verification commands were blocked by sandbox failures, so tests remain unrun. Checks could not run: the required Windows sandbox failed to start because its environment value exceeded the size limit, and workspace policy denied the elevated retry."

**What was checked**

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/internals/errors.test.js:8, 97 became 96.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 36.

Inspector: no objection.

Git: conflict; conflicts: lib/warnings.js, test/internals/errors.test.js.

Tested at 2026-12-23 09:41.

A new check takes 38 s.

**Where it is**

Internal name: c-bd3e246de0.

Repository: Akashog123/fastify. Change: bd3e246de0.

Checks use base: ae312eea4e.

Final commit: 50839e77fd.

Branch: ripcord/undo-bd3e246de0.

Trace id: trace_dc8ec0dd-7921-443a-86dc-370ec704a0c7.

**The change**

Written by Jean Michelet, on main since 2026-08-10 03:36; first released in v6.0.0-alpha.0.

Not recorded: inspector text.

[Pull request #152](<https://github.com/Akashog123/fastify/pull/152>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7287 fix(reply): do not forward hop-by-hop and stale framing headers from a Response</summary>

<a id="c-7beeccfb44"></a>

2 tests notice it, the other 2,521 give the same result as today.

npx ripcord undo 7287

Tests that notice this undo:

- test/http2/response-hop-by-hop.test.js: http2 does not forward HTTP/1 connection headers from a Response
- test/web-api.test.js: does not forward the content-length of a compressed upstream fetched with fetch()

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_acc5886f9f753c1c; 10 tool calls; 1 refused; 1 min; estimated $0.05.

> Tirion's words, not checked by us: "Restored unconditional Response header forwarding in lib/reply.js, preserving status/body handling and independent HTTP/2 trailer behavior. Only that file was edited; tests and the existing documentation rollback were untouched, and no conflict markers remain. Verification was limited by a sandbox startup failure, so tests could not run; nothing was committed. Tests could not run because the required Windows sandbox failed to start: its environment request exceeded the 32,766-character limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2513 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 09:48.

A new check takes 34 s.

**Where it is**

Internal name: c-7beeccfb44.

Repository: Akashog123/fastify. Change: 7beeccfb44.

Checks use base: ae312eea4e.

Final commit: 79030f4dc7.

Branch: ripcord/undo-7beeccfb44.

Trace id: trace_753ce33d-39b5-4a33-af63-950964cd37ad.

**The change**

Written by Matteo Collina, on main since 2026-12-11 01:58; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #153](<https://github.com/Akashog123/fastify/pull/153>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6912 refactor!: remove FSTDEP024 deprecation</summary>

<a id="c-63ef53497c"></a>

We could not do it: Conflict markers remain

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the rewrite after 2 min: Conflict markers remain.

Attempt 2 failed at the rewrite after 2 min: Conflict markers remain.

**What was checked**

Git: conflict; conflicts: fastify.js, lib/config-validator.js, lib/warnings.js.

**Where it is**

Internal name: c-63ef53497c.

Repository: Akashog123/fastify. Change: 63ef53497c.

Checks use base: ae312eea4e.

**The change**

Written by Jean Michelet, on main since 2026-08-10 02:12; first released in v6.0.0-alpha.0.

Not recorded: SonarQube, suite, inspector, Tirion, trace, branch, final commit, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6913 refactor!: remove FSTDEP023 deprecation</summary>

<a id="c-7df35fb8b4"></a>

2 tests notice it, the other 2,525 give the same result as today.

Look at this first: it changes 1 line of the security fix [35c3237573](<https://github.com/Akashog123/fastify/commit/35c32375731c111439682b2f9e6e0baed2694269>) (merged from a private advisory fork). Its tests still pass, but check that the protection is still there.

npx ripcord undo 6913

Tests that notice this undo:

- test/internals/initial-config.test.js: Should not have issues when passing stream options to Pino.js
- test/internals/initial-config.test.js: without options passed to Fastify, initialConfig should expose default values

Also lost: 1 line from 35c3237573 Merge commit from fork.

Also lost: 1 line from 63ef53497c refactor!: remove FSTDEP024 deprecation (#6912).

Also lost: 2 lines from b7b06cf4ff feat!: enable routerOptions.compile by default (#7097).

#### Read these lines in fastify.js, new in this rollback:

<pre><code>92: const { FSTDEP023 } = require(&#39;./lib/warnings.js&#39;)</code></pre>

#### Read these lines in lib/config-validator.js, new in this rollback:

<pre><code>6: const schema11 = {&quot;type&quot;:&quot;object&quot;,&quot;additionalProperties&quot;:false,&quot;properties&quot;:{&quot;connectionTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:0},&quot;keepAliveTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:72000},&quot;forceCloseConnections&quot;:{&quot;oneOf&quot;:&#91;{&quot;type&quot;:&quot;string&quot;,&quot;pattern&quot;:&quot;idle&quot;},{&quot;type&quot;:&quot;boolean&quot;}&#93;},&quot;maxRequestsPerSocket&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:0,&quot;nullable&quot;:true},&quot;requestTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:0},&quot;handlerTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;maximum&quot;:2147483647,&quot;default&quot;:0},&quot;bodyLimit&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:1048576},&quot;http2&quot;:{&quot;type&quot;:&quot;boolean&quot;},&quot;https&quot;:{&quot;if&quot;:{&quot;not&quot;:{&quot;oneOf&quot;:&#91;{&quot;type&quot;:&quot;boolean&quot;},{&quot;type&quot;:&quot;null&quot;},{&quot;type&quot;:&quot;object&quot;,&quot;additionalProperties&quot;:false,&quot;required&quot;:&#91;&quot;allowHTTP1&quot;&#93;,&quot;properties&quot;:{&quot;allowHTTP1&quot;:{&quot;type&quot;:&quot;boolean&quot;}}}&#93;}},&quot;then&quot;:{&quot;setDefaultValue&quot;:true}},&quot;ignoreTrailingSlash&quot;:{&quot;type&quot;:&quot;boolean&quot;},&quot;ignoreDuplicateSlashes&quot;:{&quot;type&quot;:&quot;boolean&quot;},&quot;disableRequestLogging&quot;:{&quot;default&quot;:false},&quot;onProtoPoisoning&quot;:{&quot;type&quot;:&quot;string&quot;,&quot;default&quot;:&quot;error&quot;},&quot;onConstructorPoisoning&quot;:{&quot;type&quot;:&quot;string&quot;,&quot;default&quot;:&quot;error&quot;},&quot;pluginTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:10000},&quot;requestIdHeader&quot;:{&quot;anyOf&quot;:&#91;{&quot;type&quot;:&quot;boolean&quot;},{&quot;type&quot;:&quot;string&quot;}&#93;,&quot;default&quot;:false},&quot;http2SessionTimeout&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:72000},&quot;exposeHeadRoutes&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:true},&quot;routerOptions&quot;:{&quot;type&quot;:&quot;object&quot;,&quot;additionalProperties&quot;:false,&quot;properties&quot;:{&quot;allowUnsafeRegex&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:false},&quot;caseSensitive&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:true},&quot;compile&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:true},&quot;constraints&quot;:{&quot;type&quot;:&quot;object&quot;,&quot;additionalProperties&quot;:{&quot;type&quot;:&quot;object&quot;,&quot;required&quot;:&#91;&quot;name&quot;,&quot;storage&quot;,&quot;validate&quot;,&quot;deriveConstraint&quot;&#93;,&quot;additionalProperties&quot;:true,&quot;properties&quot;:{&quot;name&quot;:{&quot;type&quot;:&quot;string&quot;},&quot;storage&quot;:{},&quot;validate&quot;:{},&quot;deriveConstraint&quot;:{}}}},&quot;ignoreTrailingSlash&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:false},&quot;ignoreDuplicateSlashes&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:false},&quot;maxParamLength&quot;:{&quot;type&quot;:&quot;integer&quot;,&quot;default&quot;:100},&quot;useSemicolonDelimiter&quot;:{&quot;type&quot;:&quot;boolean&quot;,&quot;default&quot;:false}}}}};
1198: module.exports.defaultInitOptions = {&quot;connectionTimeout&quot;:0,&quot;keepAliveTimeout&quot;:72000,&quot;maxRequestsPerSocket&quot;:0,&quot;requestTimeout&quot;:0,&quot;handlerTimeout&quot;:0,&quot;bodyLimit&quot;:1048576,&quot;disableRequestLogging&quot;:false,&quot;onProtoPoisoning&quot;:&quot;error&quot;,&quot;onConstructorPoisoning&quot;:&quot;error&quot;,&quot;pluginTimeout&quot;:10000,&quot;requestIdHeader&quot;:false,&quot;http2SessionTimeout&quot;:72000,&quot;exposeHeadRoutes&quot;:true,&quot;allowErrorHandlerOverride&quot;:false,&quot;routerOptions&quot;:{&quot;allowUnsafeRegex&quot;:false,&quot;caseSensitive&quot;:true,&quot;compile&quot;:true,&quot;ignoreTrailingSlash&quot;:false,&quot;ignoreDuplicateSlashes&quot;:false,&quot;maxParamLength&quot;:100,&quot;useSemicolonDelimiter&quot;:false}}</code></pre>

#### Read these lines in lib/log-controller.js, new in this rollback:

<pre><code>3: const { defaultInitOptions } = require(&#39;./config-validator&#39;)</code></pre>

#### Read these lines in lib/logger-factory.js, new in this rollback:

<pre><code>135:     return new LogController({ disableRequestLogging: options.disableRequestLogging })</code></pre>

#### Read these lines in lib/warnings.js, new in this rollback:

<pre><code>65:   FSTSEC003,
66:   FSTDEP023</code></pre>

#### Not restored

fastify.js:82: const { FSTDEP023, FSTDEP024, FSTDEP025 } = require('./lib/warnings.js')

lib/config-validator.js:6: const schema11 = {"type":"object","additionalProperties":false,"properties":{"connectionTimeout":{"type":"integer","default":0},"keepAliveTimeout":{"type":"integer","default":72000},"forceCloseConnections":{"oneOf":\[{"type":"string","pattern":"idle"},{"type":"boolean"}\]},"maxRequestsPerSocket":{"type":"integer","default":0,"nullable":true},"requestTimeout":{"type":"integer","default":0},"handlerTimeout":{"type":"integer","default":0},"bodyLimit":{"type":"integer","default":1048576},"http2":{"type":"boolean"},"https":{"if":{"not":{"oneOf":\[{"type":"boolean"},{"type":"null"},{"type":"object","additionalProperties":false,"required":\["allowHTTP1"\],"properties":{"allowHTTP1":{"type":"boolean"}}}\]}},"then":{"setDefaultValue":true}},"ignoreTrailingSlash":{"type":"boolean"},"ignoreDuplicateSlashes":{"type":"boolean"},"disableRequestLogging":{"default":false},"onProtoPoisoning":{"type":"string","default":"error"},"onConstructorPoisoning":{"type":"string","default":"error"},"pluginTimeout":{"type":"integer","default":10000},"requestIdHeader":{"anyOf":\[{"type":"boolean"},{"type":"string"}\],"default":false},"requestIdLogLabel":{"type":"string","default":"reqId"},"http2SessionTimeout":{"type":"integer","default":72000},"exposeHeadRoutes":{"type":"boolean","default":true},"routerOptions":{"type":"object","additionalProperties":false,"properties":{"allowUnsafeRegex":{"type":"boolean","default":false},"caseSensitive":{"type":"boolean","default":true},"constraints":{"type":"object","additionalProperties":{"type":"object","required":\["name","storage","validate","deriveConstraint"\],"additionalProperties":true,"properties":{"name":{"type":"string"},"storage":{},"validate":{},"deriveConstraint":{}}}},"ignoreTrailingSlash":{"type":"boolean","default":false},"ignoreDuplicateSlashes":{"type":"boolean","default":false},"maxParamLength":{"type":"integer","default":100},"useSemicolonDelimiter":{"type":"boolean","default":false}}}}};

lib/config-validator.js:1191: module.exports.defaultInitOptions = {"connectionTimeout":0,"keepAliveTimeout":72000,"maxRequestsPerSocket":0,"requestTimeout":0,"handlerTimeout":0,"bodyLimit":1048576,"disableRequestLogging":false,"onProtoPoisoning":"error","onConstructorPoisoning":"error","pluginTimeout":10000,"requestIdHeader":false,"requestIdLogLabel":"reqId","http2SessionTimeout":72000,"exposeHeadRoutes":true,"allowErrorHandlerOverride":false,"routerOptions":{"allowUnsafeRegex":false,"caseSensitive":true,"ignoreTrailingSlash":false,"ignoreDuplicateSlashes":false,"maxParamLength":100,"useSemicolonDelimiter":false}}

lib/logger-factory.js:135: return new LogController(options)

Left as it is on purpose: docs/Reference/Warnings.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the target checks after 6 min: had to edit a test line of later work (test/types/fastify.tst.ts:132).

Attempt 2 passed all checks in 7 min.

Tirion: sess_b3f6df5eabf63401, sess_33a99960e2915f2d; 26 tool calls; 6 refused; 5 min; estimated $0.48.

> Tirion's words, not checked by us: "Restored disableRequestLogging behavior and resolved source conflict markers, preserving later changes and leaving tests and documentation untouched. The difficult overlap was the validator: I reconciled it manually, but regeneration and verification were blocked by execution restrictions. No commit was made. Tests could not start because the Windows sandbox request exceeded its environment-value limit. Validator regeneration was separately denied by the command allowlist, so both remain unverified."

**What was checked**

Suite: 2531 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/logger/logging.test.js:20, 11 became 16.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 575.

Inspector: no objection.

Git: conflict; conflicts: fastify.js, lib/config-validator.js, lib/logger-factory.js, lib/warnings.js, test/internals/logger.test.js, test/types/fastify.tst.ts.

Tested at 2026-12-23 09:59.

A new check takes 33 s.

**Where it is**

Internal name: c-7df35fb8b4.

Repository: Akashog123/fastify. Change: 7df35fb8b4.

Checks use base: ae312eea4e.

Final commit: 324085483d.

Branch: ripcord/undo-7df35fb8b4.

Trace id: trace_efe0050e-d820-4e92-9d58-3c22a1250aff.

**The change**

Written by Jean Michelet, on main since 2026-08-09 21:04; first released in v6.0.0-alpha.0.

Not recorded: inspector text.

[Pull request #155](<https://github.com/Akashog123/fastify/pull/155>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 54af3f2ad6 When an async hook returns \`reply\`, the thenable only resolves once the underlying response stream ...</summary>

<a id="c-54af3f2ad6"></a>



Known flaw: the one this security fix closed (GitHub merged it from a private advisory fork)

Tests that notice this undo:

- test/internals/reply.test.js: does not fulfill when nothing was sent and the client disconnects

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_2d75f313c38eb67b; 10 tool calls; 2 refused; 1 min; estimated $0.04.

> Tirion's words, not checked by us: "Restored unconditional fulfillment in the end-of-stream success branch of \`Reply.prototype.then\`, changing only \`lib/reply.js\` and preserving later work and tests. No conflict markers remain; verification was blocked by a Windows sandbox startup failure, so tests could not run. The covering test command could not start because the required Windows sandbox exceeded its environment-value length limit; policy also blocked unsandboxed recovery. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/internals/reply.test.js:1768, 5 became 4.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 09:54.

A new check takes 35 s.

**Where it is**

Internal name: c-54af3f2ad6.

Repository: Akashog123/fastify. Change: 54af3f2ad6.

Checks use base: ae312eea4e.

Final commit: c27a617356.

Branch: ripcord/undo-54af3f2ad6.

Trace id: trace_da6ceb3b-4ae6-4927-b5e8-a1d33a818b23.

**The change**

Written by Matteo Collina, on main since 2026-12-10 14:04; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #154](<https://github.com/Akashog123/fastify/pull/154>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6908 refactor!: remove fstdep022</summary>

<a id="c-b8cb861f15"></a>

We could not do it: Conflict markers remain

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the rewrite after 2 min: Conflict markers remain.

Attempt 2 failed at the rewrite after 2 min: Conflict markers remain.

**What was checked**

Git: conflict; conflicts: build/build-validation.js, fastify.d.ts, lib/config-validator.js, lib/route.js, lib/warnings.js, test/internals/initial-config.test.js, test/router-options.test.js, test/types/fastify.tst.ts.

**Where it is**

Internal name: c-b8cb861f15.

Repository: Akashog123/fastify. Change: b8cb861f15.

Checks use base: ae312eea4e.

**The change**

Written by KaKa, on main since 2026-08-08 12:03; first released in v6.0.0-alpha.0.

Not recorded: SonarQube, suite, inspector, Tirion, trace, branch, final commit, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6915 refactor!: disable error handler overrides by default</summary>

<a id="c-bdb13216b0"></a>

2 tests notice it, the other 2,525 give the same result as today.

npx ripcord undo 6915

Tests that notice this undo:

- test/set-error-handler.test.js: setErrorHandler should throw by default if called more than once in a child scope
- test/set-error-handler.test.js: setErrorHandler should throw by default if called more than once in the same scope

Also lost: 1 line from b7b06cf4ff feat!: enable routerOptions.compile by default (#7097).

#### Read these lines in fastify.js, new in this rollback:

<pre><code>92: const { FSTWRN004 } = require(&#39;./lib/warnings.js&#39;)</code></pre>

#### Read these lines in lib/config-validator.js, new in this rollback:

<pre><code>1195: module.exports.defaultInitOptions = {&quot;connectionTimeout&quot;:0,&quot;keepAliveTimeout&quot;:72000,&quot;maxRequestsPerSocket&quot;:0,&quot;requestTimeout&quot;:0,&quot;handlerTimeout&quot;:0,&quot;bodyLimit&quot;:1048576,&quot;onProtoPoisoning&quot;:&quot;error&quot;,&quot;onConstructorPoisoning&quot;:&quot;error&quot;,&quot;pluginTimeout&quot;:10000,&quot;requestIdHeader&quot;:false,&quot;http2SessionTimeout&quot;:72000,&quot;exposeHeadRoutes&quot;:true,&quot;allowErrorHandlerOverride&quot;:true,&quot;routerOptions&quot;:{&quot;allowUnsafeRegex&quot;:false,&quot;caseSensitive&quot;:true,&quot;compile&quot;:true,&quot;ignoreTrailingSlash&quot;:false,&quot;ignoreDuplicateSlashes&quot;:false,&quot;maxParamLength&quot;:100,&quot;useSemicolonDelimiter&quot;:false}}</code></pre>

#### Not restored

fastify.js:82: const { FSTWRN004, FSTDEP023, FSTDEP024, FSTDEP025 } = require('./lib/warnings.js')

lib/config-validator.js:1265: module.exports.defaultInitOptions = {"connectionTimeout":0,"keepAliveTimeout":72000,"maxRequestsPerSocket":0,"requestTimeout":0,"handlerTimeout":0,"bodyLimit":1048576,"caseSensitive":true,"allowUnsafeRegex":false,"disableRequestLogging":false,"ignoreTrailingSlash":false,"ignoreDuplicateSlashes":false,"maxParamLength":100,"onProtoPoisoning":"error","onConstructorPoisoning":"error","pluginTimeout":10000,"requestIdHeader":false,"requestIdLogLabel":"reqId","http2SessionTimeout":72000,"exposeHeadRoutes":true,"useSemicolonDelimiter":false,"allowErrorHandlerOverride":true,"routerOptions":{"ignoreTrailingSlash":false,"ignoreDuplicateSlashes":false,"maxParamLength":100,"allowUnsafeRegex":false,"useSemicolonDelimiter":false}}

Left as it is on purpose: docs/Reference/Warnings.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_143f3ec75a82a766; 9 tool calls; 1 refused; 1 min; estimated $0.13.

> Tirion's words, not checked by us: "Restored default-allowed overrides and FSTWRN004 warnings, retaining explicit-false rejection. Resolved all source conflict markers while carefully preserving later router compilation and configuration changes; no tests or documents were edited, and nothing was committed. Test execution was blocked by a sandbox startup error. The covering check, node --test "test/set-error-handler.test.js", could not start because the required Windows sandbox exceeded its environment-value size limit. No test verdict is available."

**What was checked**

Suite: 2519 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 23.

Inspector: no objection.

Git: conflict; conflicts: build/build-validation.js, fastify.js, lib/config-validator.js.

Tested at 2026-12-23 10:02.

A new check takes 42 s.

**Where it is**

Internal name: c-bdb13216b0.

Repository: Akashog123/fastify. Change: bdb13216b0.

Checks use base: ae312eea4e.

Final commit: 786526cc63.

Branch: ripcord/undo-bdb13216b0.

Trace id: trace_24390d60-6332-460e-bad6-f90a0896fc07.

**The change**

Written by Jean Michelet, on main since 2026-08-08 00:04; first released in v6.0.0-alpha.0.

Not recorded: inspector text.

[Pull request #156](<https://github.com/Akashog123/fastify/pull/156>)

</details>

</details>

<details class="card">
<summary>Cannot be undone alone: #7295 fix(content-type): reject malformed parameter sections</summary>

<a id="c-724c9f9b05"></a>

Undo #7388 first: its tests fail without this change.

Tests that notice this undo:

- test/content-type.test.js: rejects an unterminated quoted string parameter
- test/content-type.test.js: rejects malformed parameters
- test/custom-parser.4.test.js: parameterized parser is not matched by a malformed parameter value

Blocked by: #7388 feat!: normalize body and response schema content type keys.

Git would write:

lib/content-type.js:6: \* keyValuePairsReg matches a single \`parameter-name "=" parameter-value\`

lib/content-type.js:7: \* at a parameter boundary, following RFC 9110 §5.6.6 grammar:

lib/content-type.js:25: const keyValuePairsReg = /(?:^|;)\s\*(\[\w!#$%&'\*+.^\`|\~-\]+)=("(?:\[\t\u0020\u0021\u0023-\u005b\u005d-\u007e\u0080-\u00ff\]|\\\\\[\t\u0020-\u00ff\])\*"|\[\w!#$%&'\*+.^\`|\~-\]+)/gu

lib/content-type.js:158: this.#type = type

lib/content-type.js:159: this.#subtype = subtype

lib/content-type.js:163: let matches = keyValuePairsReg.exec(paramsList)

lib/content-type.js:164: while (matches) {

lib/content-type.js:181: matches = keyValuePairsReg.exec(paramsList)

This rollback has:

lib/content-type.js:6: \* keyValuePairsReg matches parameters in a media type, following

lib/content-type.js:7: \* RFC 9110 §5.6.6 grammar:

lib/content-type.js:25: const keyValuePairsReg = /(\[\w!#$%&'\*+.^\`|\~-\]+)=("(?:\[\t\u0020\u0021\u0023-\u005b\u005d-\u007e\u0080-\u00ff\]|\\\\\[\t\u0020-\u00ff\])\*"|\[\w!#$%&'\*+.^\`|\~-\]+)/gu

lib/content-type.js:160: this.#type = type

lib/content-type.js:161: this.#subtype = subtype

lib/content-type.js:163: for (const matches of paramsList.matchAll(keyValuePairsReg)) {

#### Read these lines in lib/content-type.js, new in this rollback:

<pre><code>6:  &#42; keyValuePairsReg matches parameters in a media type, following
7:  &#42; RFC 9110 §5.6.6 grammar:
25: const keyValuePairsReg = /(&#91;&#92;w!#$%&amp;&#39;&#42;+.^&#96;&#124;~-&#93;+)=(&quot;(?:&#91;&#92;t&#92;u0020&#92;u0021&#92;u0023-&#92;u005b&#92;u005d-&#92;u007e&#92;u0080-&#92;u00ff&#93;&#124;&#92;&#92;&#91;&#92;t&#92;u0020-&#92;u00ff&#93;)&#42;&quot;&#124;&#91;&#92;w!#$%&amp;&#39;&#42;+.^&#96;&#124;~-&#93;+)/gu
163:     for (const matches of paramsList.matchAll(keyValuePairsReg)) {</code></pre>

#### Not restored

lib/content-type.js:6: \* keyValuePairsReg matches a single \`parameter-name "=" parameter-value\`

lib/content-type.js:7: \* at a parameter boundary, following RFC 9110 §5.6.6 grammar:

lib/content-type.js:25: const keyValuePairsReg = /(?:^|;)\s\*(\[\w!#$%&'\*+.^\`|\~-\]+)=("(?:\[\t\u0020\u0021\u0023-\u005b\u005d-\u007e\u0080-\u00ff\]|\\\\\[\t\u0020-\u00ff\])\*"|\[\w!#$%&'\*+.^\`|\~-\]+)/gu

lib/content-type.js:158: let matches = keyValuePairsReg.exec(paramsList)

lib/content-type.js:159: while (matches) {

lib/content-type.js:176: matches = keyValuePairsReg.exec(paramsList)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 3 min: broke 1 test of #7388, "Throw at startup on body content keys that are not exact media types".

Attempt 2 failed at the full suite after 3 min: could not get a clear test result.

Attempt 3 failed at the full suite after 4 min: broke 1 test of #7388, "Throw at startup on body content keys that are not exact media types".

Tirion: sess_934ddabc59947b63, sess_6eec09cf3e43a4a3, sess_2608dc436ab94789; 33 tool calls; 8 refused; 5 min; estimated $0.26.

> Tirion's words, not checked by us: "Changed only lib/content-type.js to restore permissive global parameter matching while preserving later caching improvements and quoted-string handling. No tests were edited, no commit was made, and no conflict markers remain. Verification was blocked by a sandbox startup failure, which also prevented inspecting the original commit. The covering tests could not run: the required Windows sandbox failed to start because its environment value exceeded the Windows size limit. No test verdict was obtained."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2515 tests passed; 1 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

Git: clean.

A new check takes 37 s.

**Where it is**

Internal name: c-724c9f9b05.

Repository: Akashog123/fastify. Change: 724c9f9b05.

Checks use base: ae312eea4e.

Final commit: b7b35c3982.

**The change**

Written by Matteo Collina, on main since 2026-12-09 21:06; first released in v6.0.0-alpha.7.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>We could not do it: #6897 refactor(types)!: remove deprecated FastifyPlugin type</summary>

<a id="c-1d1cf69d0a"></a>

No test notices this undo, and Git has no answer to compare it with.

No test is recorded as noticing this undo.

Left as it is on purpose: docs/Reference/Validation-and-Serialization.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 3 min: 2 lines of the change were still there, first fastify.d.ts:69.

Attempt 2 passed all checks in 5 min.

Tirion: sess_6071eda68bb6caff, sess_d5e8be38d26b6604; 17 tool calls; 4 refused; 2 min; estimated $0.14.

> Tirion's words, not checked by us: "Removed both \`http2?: false\` additions and restored the original options-only \`FastifyPlugin\` alias, deprecation comment, import, and export. Only the two allowed files were edited; validation work and documentation were untouched, and no conflict markers were found in searched files. Verification was blocked by shell sandbox startup failures; nothing was committed. Checks could not run: the required Windows sandbox failed to start because its request exceeded the environment-value size limit. Type checks were also blocked by the workspace command allowlist."

**What was checked**

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: conflict; conflicts: test/validation-error-handling.test.js.

Tested at 2026-12-23 10:11.

A new check takes 39 s.

**Where it is**

Internal name: c-1d1cf69d0a.

Repository: Akashog123/fastify. Change: 1d1cf69d0a.

Checks use base: ae312eea4e.

Final commit: dec334bbbc.

Branch: ripcord/undo-1d1cf69d0a.

Trace id: trace_bf4bfd54-42f0-43f9-bd07-a06c55d7ca13.

**The change**

Written by Antonio Tripodi, on main since 2026-08-04 12:33; first released in v6.0.0-alpha.0.

Not recorded: inspector text.

[Pull request #157](<https://github.com/Akashog123/fastify/pull/157>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6845 fix: clear trailer state when removing all trailers</summary>

<a id="c-7299a57d3f"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 6845

Tests that notice this undo:

- test/reply-trailers.test.js: remove all trailers should behave like no trailers were registered
- test/reply-trailers.test.js: remove all trailers

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_31e362a3574e5165; 8 tool calls; 1 refused; 57 s; estimated $0.09.

> Tirion's words, not checked by us: "Resolved only lib/reply.js, restoring empty trailer-header setup while preserving HTTP/2 handling and later stream lifecycle fixes; no conflict markers remain, and nothing was committed. The tricky part was combining both conflict sides selectively; tests could not run because the required Windows sandbox failed to start. Verification is blocked: the trailer test command could not start because the required Windows sandbox exceeded an environment-value size limit. No test verdict was obtained."

**What was checked**

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 4.

Inspector: no objection.

Git: conflict; conflicts: lib/reply.js, test/reply-trailers.test.js.

Tested at 2026-12-23 10:14.

A new check takes 45 s.

**Where it is**

Internal name: c-7299a57d3f.

Repository: Akashog123/fastify. Change: 7299a57d3f.

Checks use base: ae312eea4e.

Final commit: a5f7eec10c.

Branch: ripcord/undo-7299a57d3f.

Trace id: trace_92f5bea8-88f5-4881-a66b-7869d5cd2367.

**The change**

Written by Ram, on main since 2026-08-03 19:07; first released in v5.11.3.

Not recorded: inspector text.

[Pull request #158](<https://github.com/Akashog123/fastify/pull/158>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6990 fix: key the serialization cache by httpStatus and contentType</summary>

<a id="c-34402707b7"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6990

Tests that notice this undo:

- test/internals/reply-serialize.test.js: Should compile a new serialize fn when the metadata changes

Git would write:

lib/reply.js:473: // Check if serialize function already compiled

lib/reply.js:474: if (this\[kRouteContext\]\[kReplyCacheSerializeFns\]?.has(schema)) {

lib/reply.js:475: serialize = this\[kRouteContext\]\[kReplyCacheSerializeFns\].get(schema)

lib/reply.js:476: } else {

This rollback has:

lib/reply.js:473: serialize = this\[kRouteContext\]\[kReplyCacheSerializeFns\]?.get(schema)

lib/reply.js:474: 

lib/reply.js:475: if (serialize == null) {

#### Read these lines in lib/reply.js, new in this rollback:

<pre><code>473:     serialize = this&#91;kRouteContext&#93;&#91;kReplyCacheSerializeFns&#93;?.get(schema)</code></pre>

#### Not restored

lib/reply.js:441: // Check if serialize function already compiled

lib/reply.js:442: if (this\[kRouteContext\]\[kReplyCacheSerializeFns\]?.has(schema)) {

lib/reply.js:443: serialize = this\[kRouteContext\]\[kReplyCacheSerializeFns\].get(schema)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_0d7dbb4079a43225; 12 tool calls; 2 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Restored direct per-schema serialization caching in lib/reply.js, preserving content-type normalization and compiler arguments. No other files were edited, no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup failure, so tests could not run. The test command could not start: the Windows sandbox request exceeded its environment-value length limit (74,650 characters versus 32,766). No test verdict is available."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/internals/reply-serialize.test.js:66, 7 became 4.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 9.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 10:15.

A new check takes 43 s.

**Where it is**

Internal name: c-34402707b7.

Repository: Akashog123/fastify. Change: 34402707b7.

Checks use base: ae312eea4e.

Final commit: b5dd2494f8.

Branch: ripcord/undo-34402707b7.

Trace id: trace_586e8e66-be40-4f8f-afaf-4cfdceae6a6e.

**The change**

Written by Lazizbek Ergashev, on main since 2026-12-04 15:12; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #159](<https://github.com/Akashog123/fastify/pull/159>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6879 fix: add http method override warning</summary>

<a id="c-0e9a3b35d8"></a>

Given up after 3 attempts. The last one was refused because 4 lines of the change were still there, first fastify.js:882.

No test is recorded as noticing this undo.

#### Read these lines in lib/warnings.js, new in this rollback:

<pre><code>13:  &#42; Deprecation Codes FSTDEP022 through FSTDEP025 were used by v5 and MUST NOT be reused.</code></pre>

#### Read these lines in types/instance.d.ts, new in this rollback:

<pre><code>670:   addHttpMethod(
671:     method: string,
672:     methodOptions?: { hasBody?: boolean; overrideExisting?: boolean }</code></pre>

#### Not restored

fastify.js:83: const { FSTWRN004, FSTDEP023, FSTDEP024 } = require('./lib/warnings.js')

fastify.js:826: function addHttpMethod (method, { hasBody = false } = {}) {

lib/warnings.js:14: \*                             - FSTDEP022 is used by v5 and MUST NOT be reused.

lib/warnings.js:74: FSTDEP024

types/instance.d.ts:666: addHttpMethod(method: string, methodOptions?: { hasBody: boolean }): FastifyInstance\<RawServer, RawRequest, RawReply,

#### Also removed

This undo also takes out 1 line that is older than the change.

- types/instance.d.ts:674: Logger, TypeProvider>;

Left as it is on purpose: docs/Reference/Server.md, docs/Reference/Warnings.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 3 min: 8 lines of the change were still there, first fastify.js:882.

Attempt 2 failed at the full suite after 4 min: Failed checks: lint.

Attempt 3 failed at the source trace after 3 min: 4 lines of the change were still there, first fastify.js:882.

Tirion: sess_405f5f86a0aaaed1, sess_193fc02d260139bb, sess_83e7859974032e03; 29 tool calls; 6 refused; 4 min; estimated $0.31.

> Tirion's words, not checked by us: "Resolved source conflicts in only the three allowed files, preserving the v6 override contract, security warnings, and code reservations while keeping TypeScript lines under 120 characters. The tricky part was retaining the later override behavior rather than mechanically reversing it; tests and lint were blocked by sandbox startup failures. No commit was made, and Git’s index still records unmerged files. Verification could not run: both the regression test and ESLint were blocked before launch because the Windows sandbox environment exceeded its size limit."

**What was checked**

Trace: 4 lines of the original source change left.

Git: conflict; conflicts: fastify.js, lib/warnings.js, test/http-methods/custom-http-methods.test.js.

**Where it is**

Internal name: c-0e9a3b35d8.

Repository: Akashog123/fastify. Change: 0e9a3b35d8.

Checks use base: ae312eea4e.

Final commit: 0aa57285d5.

**The change**

Written by Jean Michelet, on main since 2026-07-30 15:30; first released in v5.11.1.

Not recorded: SonarQube, suite, inspector, branch, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Cannot be undone alone: #6865 fix: honor quoted-string in Content-Type parameter values</summary>

<a id="c-29bdcbb91f"></a>

Undo #7295 first: its tests fail without this change.

Tests that notice this undo:

- test/content-type.test.js: does not leak a fake parameter out of a quoted value
- test/content-type.test.js: preserves a semicolon inside a quoted parameter value
- test/content-type.test.js: unescapes a quoted-pair inside a quoted-string
- test/internals/reply.test.js: reply.send should not treat charset= inside a quoted parameter value as an already-declared charset

Also lost: 11 lines from 724c9f9b05 fix(content-type): reject malformed parameter sections (#7295).

Blocked by: #7295 fix(content-type): reject malformed parameter sections.

#### Read these lines in lib/content-type.js, new in this rollback:

<pre><code>6:  &#42; Match parameter segments without skipping malformed input. Sticky matching
7:  &#42; requires the entire section to be consumed, including empty segments and
8:  &#42; trailing semicolons. Values are tokens or simply delimited quoted values;
9:  &#42; semicolons remain parameter boundaries and backslashes are not escapes.
11:  &#42; This deliberately excludes the escaped-quote/semicolon case in the later
12:  &#42; full-grammar test: accepting and decoding it would restore the behavior
13:  &#42; being reverted.
21: const keyValuePairsReg = /&#91; &#92;t&#93;&#42;(?:(&#91;&#92;w!#$%&amp;&#39;&#42;+.^&#96;&#124;~-&#93;+)=(&quot;&#91;&#92;t&#92;u0020&#92;u0021&#92;u0023-&#92;u003a&#92;u003c-&#92;u007e&#92;u0080-&#92;u00ff&#93;&#42;&quot;&#124;&#91;&#92;w!#$%&amp;&#39;&#42;+.^&#96;&#124;~-&#93;+)&#91; &#92;t&#93;&#42;)?(?:;&#124;$)/yu
166:         this.#parameters.set(key, matches&#91;2&#93;)</code></pre>

#### Not restored

lib/content-type.js:6: \* keyValuePairsReg is used to split the parameters list into associated

lib/content-type.js:7: \* key value pairings. The leading \`(?:^|;)\s\*\` anchor ensures the regex

lib/content-type.js:8: \* only attempts matches at parameter boundaries, preventing quadratic

lib/content-type.js:9: \* backtracking on malformed input.

lib/content-type.js:14: const keyValuePairsReg = /(?:^|;)\s\*(\[\w!#$%&'\*+.^\`|\~-\]+)=(\[^;\]\*)/gm

lib/content-type.js:145: if (value.at(-1) !== '"') {

lib/content-type.js:146: this.#parameters.set(key, 'invalid quoted string')

lib/content-type.js:150: // We should probably verify the value matches a quoted string

lib/content-type.js:151: // (`https://httpwg.org/specs/rfc9110.html#rule.quoted-string)` value.

lib/content-type.js:152: // But we are not really doing much with the parameter values, so we

lib/content-type.js:153: // are omitting that at this time.

lib/content-type.js:158: matches = keyValuePairsReg.exec(paramsList)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 4 min: broke 1 test of #7295, "accepts the full parameters grammar".

Attempt 2 failed at the full suite after 3 min: broke 1 test of #7295, "accepts the full parameters grammar".

Tirion: sess_32b14af3490a2350, sess_ad88d84c65137b00; 16 tool calls; 3 refused; 3 min; estimated $0.17.

> Tirion's words, not checked by us: "Changed only lib/content-type.js, removing conflict markers and quoted-string escape handling while retaining strict validation and cache/media-type improvements. The later full-grammar expectation inherently requires the removed behavior, so it cannot also be preserved unchanged. Verification was blocked by sandbox startup failure; nothing was committed. Tests could not run because the required Windows sandbox failed to start: its request exceeded the environment-value size limit. No test verdict was obtained."

**What was checked**

Suite: 2514 tests passed; 1 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: lib/content-type.js, test/content-type.test.js.

A new check takes 34 s.

**Where it is**

Internal name: c-29bdcbb91f.

Repository: Akashog123/fastify. Change: 29bdcbb91f.

Checks use base: ae312eea4e.

Final commit: 18f643d40d.

**The change**

Written by aqu, on main since 2026-07-30 14:52; first released in v5.11.0.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #7270 fix(server): do not crash when the interface list cannot be enumerated</summary>

<a id="c-c38830f1c6"></a>

1 test notices it, the other 2,526 give the same result as today.

npx ripcord undo 7270

Tests that notice this undo:

- test/listen.1.test.js: listen works when the interface list cannot be enumerated

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_1df9af4a74b27d9a; 9 tool calls; 2 refused; 54 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored direct enumeration in lib/server.js, preserving filtering, ordering, mapping, non-wildcard behavior, and logging; no other files changed or conflict markers remain. Verification was blocked by a sandbox startup error, so tests could not run. No commit was made. The test command could not start because the required Windows sandbox rejected an oversized environment value; policy also blocked an unsandboxed retry. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 10:30.

A new check takes 38 s.

**Where it is**

Internal name: c-c38830f1c6.

Repository: Akashog123/fastify. Change: c38830f1c6.

Checks use base: ae312eea4e.

Final commit: 6937fd227a.

Branch: ripcord/undo-c38830f1c6.

Trace id: trace_c8ffcbc6-ba88-4efd-8aa1-82c5948d4bf2.

**The change**

Written by Domain, on main since 2026-11-28 21:36; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #160](<https://github.com/Akashog123/fastify/pull/160>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6881 fix: uncatchable throws in writeHead when using async hook</summary>

<a id="c-01ca8393b9"></a>

Given up after 2 attempts. Each one the test file test/reply-error.test.js did not end as it does today.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 5 min: the test file test/reply-error.test.js did not end as it does today.

Attempt 2 failed at the full suite after 5 min: the test file test/reply-error.test.js did not end as it does today.

Tirion: sess_7598a04ec52b0edc, sess_bb8d5d412e2d8f54; 17 tool calls; 4 refused; 2 min; estimated $0.13.

> Tirion's words, not checked by us: "Restored the direct next call in lib/hooks.js, preserving timeout safeguards and leaving all tests untouched; only the allowed file changed, and no conflict markers remain. Verification was blocked by a Windows sandbox startup error, so tests could not run. No commit was made. The covering test command could not start: the required Windows sandbox exceeded an environment-value length limit, and the recovery attempt was denied by policy. No test verdict is available."

**What was checked**

Suite: 2516 tests passed; 3 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: test/reply-error.test.js.

A new check takes 53 s.

**Where it is**

Internal name: c-01ca8393b9.

Repository: Akashog123/fastify. Change: 01ca8393b9.

Checks use base: ae312eea4e.

Final commit: e34988063b.

**The change**

Written by KaKa, on main since 2026-07-30 14:50; first released in v5.11.0.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6854 perf: reuse cached content types for response serialization</summary>

<a id="c-97d10c26a3"></a>

1 test notices it, the other 2,526 give the same result as today.

npx ripcord undo 6854

Tests that notice this undo:

- test/schema-serialization.test.js: reuse parsed content type when selecting response serializer

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 6 min.

Tirion: sess_58182b47080f637d; 9 tool calls; 2 refused; 53 s; estimated $0.09.

> Tirion's words, not checked by us: "Changed only the three serializer parsing calls in lib/schemas.js to new ContentType(contentType), preserving later logic and all tests; no conflict markers remain and nothing was committed. Verification was blocked by a Windows sandbox startup error, so the tests could not run. The covering test could not run: the required Windows sandbox failed to start because an environment value exceeds the OS length limit, and unsandboxed execution was denied."

**What was checked**

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 3.

Inspector: no objection.

Git: conflict; conflicts: test/schema-serialization.test.js.

Tested at 2026-12-23 10:37.

A new check takes 38 s.

**Where it is**

Internal name: c-97d10c26a3.

Repository: Akashog123/fastify. Change: 97d10c26a3.

Checks use base: ae312eea4e.

Final commit: 7175e340e5.

Branch: ripcord/undo-97d10c26a3.

Trace id: trace_4815714d-ccb6-4caa-8344-eb187236599c.

**The change**

Written by Gürgün Dayıoğlu, on main since 2026-07-18 19:41; first released in v5.11.0.

Not recorded: inspector text.

[Pull request #161](<https://github.com/Akashog123/fastify/pull/161>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7250 fix: configure the router with the validated boolean router options</summary>

<a id="c-a94dc370a0"></a>

1 test notices it, the other 2,526 give the same result as today.

npx ripcord undo 7250

Tests that notice this undo:

- test/router-options.test.js: router is configured with the validated value of boolean router options

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_7c5ea99275ac8b22; 8 tool calls; 2 refused; 53 s; estimated $0.06.

> Tirion's words, not checked by us: "Removed only the boolean router option list, copy loop, and explanatory comment from fastify.js, preserving surrounding behavior; tests and documentation remain untouched, with no conflict markers or commit. Verification was blocked by a Windows sandbox startup error, so neither the requested git show nor the router tests could run. The router test command could not start because the required Windows sandbox exceeded its environment-value size limit; the workspace hook also forbids unsandboxed execution. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 10:39.

A new check takes 35 s.

**Where it is**

Internal name: c-a94dc370a0.

Repository: Akashog123/fastify. Change: a94dc370a0.

Checks use base: ae312eea4e.

Final commit: 4594bd5f97.

Branch: ripcord/undo-a94dc370a0.

Trace id: trace_a7b6b895-66a9-4edd-853a-f24a6c471277.

**The change**

Written by Matteo Collina, on main since 2026-11-26 20:53; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #162](<https://github.com/Akashog123/fastify/pull/162>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6832 feat: rfc10008 http query method</summary>

<a id="c-6e680c3e81"></a>

Given up after 3 attempts. The last one broke 3 tests of #5768, "ensure name and codes of Errors are identical", 2 of #6217, 3 of #5920 and 3 more changes.

Tests that notice this undo:

- test/internals/errors.test.js: FST_ERR_ROUTE_MISSING_CONTENT_TYPE
- test/rfc-10008.test.js: should return 400 if Content-Type header is missing for QUERY method
- test/rfc-10008.test.js: should return 400 if invalid content is provided for QUERY method
- test/rfc-10008.test.js: should return 415 if unsupported media type is provided for QUERY method
- test/rfc-10008.test.js: support adding QUERY method though fastify.query
- and 1 more

Also lost: 1 line from 2cbb98e25f perf!: create default validation errors without a stack trace (#7057).

Also lost: 1 line from bc25b7499a fix: remove error when HTTP QUERY request has empty body (#6929).

#### Not restored

types/instance.d.ts:452: setNotFoundHandler\<RouteGeneric extends RouteGenericInterface = RouteGenericInterface, ContextConfig extends ContextConfigDefault = ContextConfigDefault, TypeProvider extends FastifyTypeProvider = FastifyTypeProviderDefault, SchemaCompiler extends FastifySchema = FastifySchema> (

types/instance.d.ts:456: setNotFoundHandler\<RouteGeneric extends RouteGenericInterface = RouteGenericInterface, ContextConfig extends ContextConfigDefault = ContextConfigDefault, TypeProvider extends FastifyTypeProvider = FastifyTypeProviderDefault, SchemaCompiler extends FastifySchema = FastifySchema> (

#### Also removed

This undo also takes out 1 line that is older than the change.

- lib/handle-request.js:50: if (ctHeader === undefined) {

Left as it is on purpose: docs/Reference/Errors.md, docs/Reference/Server.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 5 min: broke 3 tests of #5768, "ensure name and codes of Errors are identical", 2 of #6217, 3 of #5920 and 3 more changes.

Attempt 2 failed at the full suite after 5 min: broke 1 test of #5768, "Ensure that non-existing errors are not in Errors.md documented", 1 of #5920, 1 of #6929 and 2 more changes.

Attempt 3 failed at the full suite after 5 min: broke 3 tests of #5768, "ensure name and codes of Errors are identical", 2 of #6217, 3 of #5920 and 3 more changes.

Tirion: sess_1edd865c543441e5, sess_a441b482d08c6417, sess_982da51b10a8601d; 36 tool calls; 5 refused; 5 min; estimated $0.63.

> Tirion's words, not checked by us: "Resolved the allowed source files to remove QUERY support and enforcement while preserving later error handling, media-type validation, and formatting. No source conflict markers remain; tests and documentation were untouched, and nothing was committed. Overlapping changes required selective resolution; lint and test execution were blocked by the Windows sandbox startup failure. Verification could not run: the Windows sandbox failed before launching ESLint or tests because an environment value exceeded Windows’ length limit."

**What was checked**

Suite: 2502 tests passed; 10 failed; 2 known red; 6 skipped.

Recounted: test/internals/errors.test.js:8, 97 became 95.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: lib/errors.js, lib/handle-request.js, types/errors.d.ts, types/instance.d.ts, test/internals/errors.test.js, test/rfc-10008.test.js, test/types/errors.tst.ts.

A new check takes 36 s.

**Where it is**

Internal name: c-6e680c3e81.

Repository: Akashog123/fastify. Change: 6e680c3e81.

Checks use base: ae312eea4e.

Final commit: 1612dd716f.

**The change**

Written by KaKa, on main since 2026-07-16 14:47; first released in v5.11.0.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6680 fix: derive request.port from request.host</summary>

<a id="c-6ac2e95370"></a>

1 test notices it, the other 2,525 give the same result as today.

npx ripcord undo 6680

Tests that notice this undo:

- test/internals/request.test.js: Request with trust proxy - x-forwarded-host header has precedence over host

Also lost: 1 line from 05869c5cca perf(request): hoist port regex to module level (#7110).

#### Read these lines in lib/request.js, new in this rollback:

<pre><code>269:       const matches = PORT&#95;REGEX.exec(host)</code></pre>

#### Not restored

lib/request.js:263: const matches = portReg.exec(host)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_60b57296d7d75b2a; 10 tool calls; 1 refused; 56 s; estimated $0.07.

> Tirion's words, not checked by us: "Resolved only lib/request.js: port parsing uses Host, then :authority, retaining PORT_REGEX and later proxy security protections. Conflict markers are gone; tests remain untouched and nothing was committed. Verification was blocked by a sandbox startup error; Git still records the file as unmerged. The covering test could not run: the required Windows sandbox failed to start because its environment payload exceeded the 32,766-character limit. No test verdict is available."

**What was checked**

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Recounted: test/internals/request.test.js:335, 3 became 2.

Recounted: test/internals/request.test.js:376, 4 became 2.

Recounted: test/trust-proxy.test.js:53, 11 became 13.

Recounted: test/trust-proxy.test.js:76, 7 became 8.

Recounted: test/trust-proxy.test.js:92, 7 became 8.

Recounted: test/trust-proxy.test.js:137, 8 became 9.

Recounted: test/trust-proxy.test.js:153, 27 became 30.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 36.

Inspector: no objection.

Git: conflict; conflicts: lib/request.js, test/trust-proxy.test.js.

Tested at 2026-12-23 10:44.

A new check takes 36 s.

**Where it is**

Internal name: c-6ac2e95370.

Repository: Akashog123/fastify. Change: 6ac2e95370.

Checks use base: ae312eea4e.

Final commit: 284f4db217.

Branch: ripcord/undo-6ac2e95370.

Trace id: trace_a652ace2-be23-47cf-89f3-57c1b2986514.

**The change**

Written by Matteo Collina, on main since 2026-07-05 14:50; first released in v5.10.0.

Not recorded: inspector text.

[Pull request #163](<https://github.com/Akashog123/fastify/pull/163>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7233 fix: use "URI Too Long" as the error label for FST_ERR_MAX_PARAM_LENGTH</summary>

<a id="c-6de5abedb2"></a>

1 test notices it, the other 2,526 give the same result as today.

npx ripcord undo 7233

Tests that notice this undo:

- test/router-options.test.js: Should honor maxParamLength option

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_8fe80b2b095238f3; 9 tool calls; 1 refused; 55 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored only the error label in fastify.js to “Bad Request,” preserving status 414 and all other behavior; tests and documentation were untouched. No conflict markers remain in fastify.js. Verification was blocked by a sandbox startup error, so the commit inspection and tests could not run. The covering test command, \`node --test "test/router-options.test.js"\`, could not start because the required Windows sandbox exceeded an environment-value size limit; no test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2519 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 10:48.

A new check takes 37 s.

**Where it is**

Internal name: c-6de5abedb2.

Repository: Akashog123/fastify. Change: 6de5abedb2.

Checks use base: ae312eea4e.

Final commit: 367c0ff8f2.

Branch: ripcord/undo-6de5abedb2.

Trace id: trace_af09dd62-4843-4b40-9567-ef5ce1549926.

**The change**

Written by Lalith kishore C, on main since 2026-11-21 18:28; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #164](<https://github.com/Akashog123/fastify/pull/164>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6831 perf: reduce per-request overhead in the request lifecycle</summary>

<a id="c-5f4871f931"></a>

No test notices this undo, and Git has no answer to compare it with.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_5d7e887966d691da; 11 tool calls; 2 refused; 1 min; estimated $0.13.

> Tirion's words, not checked by us: "Removed the remaining shortcuts and conflict markers, preserving later logger options, byte-length reuse, and HTTP/2 chunking; only allowed files changed, with no commit. The overlapping changes required selective resolution, and verification was blocked because the required Windows sandbox could not start. The test command could not run: the required Windows sandbox failed to start because its environment exceeded Windows’ size limit. No test verdict was obtained."

**What was checked**

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 5.

Inspector: no objection.

Git: conflict; conflicts: lib/reply.js, lib/route.js.

Tested at 2026-12-23 10:53.

A new check takes 56 s.

**Where it is**

Internal name: c-5f4871f931.

Repository: Akashog123/fastify. Change: 5f4871f931.

Checks use base: ae312eea4e.

Final commit: faaac8a928.

Branch: ripcord/undo-5f4871f931.

Trace id: trace_fcdf35e2-8679-4648-919a-4181c2a9758f.

**The change**

Written by Matteo Collina, on main since 2026-07-05 14:14; first released in v5.10.0.

Not recorded: inspector text.

[Pull request #165](<https://github.com/Akashog123/fastify/pull/165>)

</details>

</details>

<details class="card">
<summary>Cannot be undone alone: #6830 fix: use ContentType to detect \`json\` and \`charset\` in reply.send</summary>

<a id="c-6f63ce9324"></a>

Undo #6865, #7295 and #6854 first: their tests fail without this change.

Tests that notice this undo:

- test/content-type.test.js: allow access cache
- test/content-type.test.js: returns same instance for the same content type string
- test/internals/reply.test.js: non-string with custom json's content-type SHOULD be serialized as json
- test/internals/reply.test.js: Reply should handle JSON content type with a charset

Also lost: 4 lines from 0d945819be perf: use a FIFO cache for parsed content-types (#7071).

Also lost: 8 lines from 81778e138f perf: do not read req.headers in the route handler (#7380).

Also lost: 1 line from 823281459d feat!: normalize body and response schema content type keys (#7388).

Also lost: 1 line from eaff726a68 feat: add \`Reply.prototype.mediaType\` (#6932).

Blocked by: #6865 fix: honor quoted-string in Content-Type parameter values; #7295 fix(content-type): reject malformed parameter sections; #6854 perf: reuse cached content types for response serialization.

#### Read these lines in lib/content-type.js, new in this rollback:

<pre><code>87:   // Compatibility for schema serializer callers outside the rollback scope.
88:   // Content-type caching belongs to the request&#39;s parser, not this class.
89:   static from (value) {
90:     return new ContentType(value)</code></pre>

#### Read these lines in lib/reply.js, new in this rollback:

<pre><code>61: const ContentType = require(&#39;./content-type&#39;)
70:   return new ContentType(contentType).mediaType ?? contentType
106:       if (contentTypeHeader === undefined) return undefined
107:       return new ContentType(contentTypeHeader).mediaType</code></pre>

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 4 min: broke 1 test of #7295, "accepts the full parameters grammar" and 1 of #6865.

Attempt 2 failed at the source trace after 3 min: 20 lines of the change were still there, first lib/content-type-parser.js:4.

Attempt 3 failed at the full suite after 4 min: broke 1 test of #7295, "accepts the full parameters grammar", 1 of #6865 and 1 of #6854.

Tirion: sess_e429458f10094ca2, sess_bf720038273baee3, sess_44c1c83dacd1ecbd; 34 tool calls; 5 refused; 5 min; estimated $0.47.

> Tirion's words, not checked by us: "Resolved source conflict markers and removed shared caching and parameter-key lowercasing, preserving later fixes and the restored LRU/raw-header behavior. The undo remains incomplete: forbidden-to-edit lib/schemas.js requires ContentType.from, so an uncached compatibility factory remains. Tests were blocked by sandbox startup failure; no tests were changed and nothing was committed. Verification could not run: the required Windows sandbox failed to start because its MXC environment value exceeded the size limit, and elevated execution was denied by workspace policy."

**What was checked**

Suite: 2513 tests passed; 3 failed; 2 known red; 6 skipped.

Recounted: test/internals/reply.test.js:1265, 10 became 8.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: lib/content-type.js, lib/reply.js, test/content-type.test.js.

A new check takes 36 s.

**Where it is**

Internal name: c-6f63ce9324.

Repository: Akashog123/fastify. Change: 6f63ce9324.

Checks use base: ae312eea4e.

Final commit: 36811195c8.

**The change**

Written by KaKa, on main since 2026-07-05 13:27; first released in v5.10.0.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: 7e0c8febb2 fix(route): apply prefixTrailingSlash to HEAD routes declared explicitly</summary>

<a id="c-7e0c8febb2"></a>

2 tests notice it, the other 2,524 give the same result as today.

npx ripcord undo c-7e0c8febb2

Tests that notice this undo:

- test/route.7.test.js: HEAD routes declared explicitly follow prefixTrailingSlash: 'both'
- test/route.7.test.js: HEAD routes declared explicitly follow prefixTrailingSlash: 'no-slash'

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_d9be8a2b49314892; 7 tool calls; 1 refused; 49 s; estimated $0.03.

> Tirion's words, not checked by us: "Restored \`opts.method .== 'HEAD'\` and removed its associated comment in \`lib/route.js\`, leaving unrelated code and tests untouched; no commit was made. Verification was blocked because the required Windows sandbox failed to start, preventing both the requested commit inspection and test execution. The covering test command, \`node --test "test/route.7.test.js"\`, was attempted after the edit but could not run because the required Windows sandbox failed to start. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2516 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 10:57.

A new check takes 36 s.

**Where it is**

Internal name: c-7e0c8febb2.

Repository: Akashog123/fastify. Change: 7e0c8febb2.

Checks use base: ae312eea4e.

Final commit: a5cfaea3df.

Branch: ripcord/undo-7e0c8febb2.

Trace id: trace_9ac62e21-256c-4739-bac9-b55371ee76c6.

**The change**

Written by André Cruz, on main since 2026-11-13 15:35; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #166](<https://github.com/Akashog123/fastify/pull/166>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6580 feat: introduce log controller layer</summary>

<a id="c-75d74e1af7"></a>

Given up after 3 attempts. The last one broke 1 test of #7343, "logs an error the released payload emits instead of crashing", 5 of #7381, 33 of #7243 and 3 more changes.

Tests that notice this undo:

- test/internals/errors.test.js: ensure name and codes of Errors are identical
- test/internals/errors.test.js: Ensure that all errors are in errors.d.ts
- test/internals/errors.test.js: Ensure that all errors are in Errors.md documented
- test/internals/errors.test.js: Ensure that all errors are in Errors.md TOC
- test/internals/errors.test.js: Ensure that non-existing errors are not in errors.d.ts
- and 31 more

Also lost: 2 lines from 63ef53497c refactor!: remove FSTDEP024 deprecation (#6912).

Also lost: 1 line from 7df35fb8b4 refactor!: remove FSTDEP023 deprecation (#6913).

Also lost: 1 line from 9132a24c55 Merge commit from fork.

Also lost: 1 line from 99ebcf0b14 fix(reply): release stream payloads sent after the http2 stream closed (#7343).

Also lost: 2 lines from 9eaef5123b fix: pass null instead of undefined to requestCompleted on success (#6837).

Also lost: 1 line from b8cb861f15 refactor!: remove fstdep022 (#6908).

Also lost: 5 lines from d26726333f style(types): enforce max line length (#6864).

Also lost: 161 lines from eb0875825a fix(logger): route all internal log lines through LogController (#7243).

#### Read these lines in fastify.js, new in this rollback:

<pre><code>250:     // Preserve later logging sites that cannot be changed by this rollback.
251:     &#95;legacyLogging: require(&#39;./lib/logger-factory&#39;).legacyLogging,</code></pre>

#### Read these lines in lib/error-handler.js, new in this rollback:

<pre><code>48:           reply.log.warn({ req: reply.request, res: reply, err: error }, error?.message)</code></pre>

#### Read these lines in lib/logger-factory.js, new in this rollback:

<pre><code>26:     reqId
131: // Fixed adapters for later call sites outside the rollback scope. No lifecycle
132: // policy or user customization lives here; request logging is handled directly.
133: const legacyLogging = Object.freeze({
134:   replyAlreadySent (err, request, reply) {
135:     reply.log.warn({ err })
137:   promiseRejectedAfterSent (err, request, reply) {
138:     reply.log.error({ err }, &#39;Promise errored, but reply.sent = true was set&#39;)
140:   headStreamError (err, request, reply) {</code></pre><p>and 12 more</p>

#### Not restored

build/build-validation.js:43: requestIdLogLabel: 'reqId',

fastify.js:82: const { FSTWRN004 } = require('./lib/warnings.js')

fastify.js:879: const requestIdLogLabel = options.requestIdLogLabel || 'reqId'

fastify.js:904: options.requestIdLogLabel = requestIdLogLabel

lib/context.js:9: kOptions,

lib/context.js:27: requestIdLogLabel,

lib/context.js:59: this.requestIdLogLabel = requestIdLogLabel || server\[kOptions\].requestIdLogLabel

lib/error-handler.js:40: reply.log.warn(

lib/error-handler.js:41: { req: reply.request, res: reply, err: error },

lib/error-handler.js:97: error?.message

lib/logger-factory.js:24: \[context.requestIdLogLabel\]: reqId

lib/route.js:474: // Set initial value; will be re-evaluated after FastifyRequest is constructed if it's a function

lib/route.js:475: childLogger\[kDisableRequestLogging\] = disableRequestLoggingFn ? false : disableRequestLogging

lib/warnings.js:56: FSTDEP022

Left as it is on purpose: docs/Reference/Server.md, docs/Reference/Warnings.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 7 min: 1 line of the change was still there, first lib/log-controller.js:1.

Attempt 2 failed at the rewrite after 1 min: Tirion changed nothing.

Attempt 3 failed at the full suite after 8 min: broke 1 test of #7343, "logs an error the released payload emits instead of crashing", 5 of #7381, 33 of #7243 and 3 more changes.

Tirion: sess_1fa7cca6aed60cec, sess_f71c66a83af81c8a; 28 tool calls; 4 refused; 5 min; estimated $0.80.

> Tirion's words, not checked by us: "Removed the public log-controller layer, restored direct logging, and preserved later safeguards within the allowed files. The difficult dependency was later logging in disallowed files; fixed internal adapters preserve those calls. Verification and Git’s conflict-index cleanup remain blocked by the Windows sandbox startup failure; nothing was committed. Tests could not run: the required Windows sandbox failed before Node launched because an environment value exceeded Windows’ 32,766-character limit. No verification verdict is available."

**What was checked**

Suite: 2443 tests passed; 42 failed; 2 known red; 6 skipped.

Recounted: test/internals/errors.test.js:8, 97 became 96.

Recounted: test/logger/logging.test.js:19, 11 became 10.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: build/build-validation.js, fastify.d.ts, fastify.js, lib/error-handler.js, lib/four-oh-four.js, lib/log-controller.js, lib/logger-factory.js, lib/route.js, lib/warnings.js, types/instance.d.ts, types/logger.d.ts, test/internals/errors.test.js, test/internals/logger.test.js, test/logger/logging.test.js.

A new check takes 44 s.

**Where it is**

Internal name: c-75d74e1af7.

Repository: Akashog123/fastify. Change: 75d74e1af7.

Checks use base: ae312eea4e.

Final commit: 957fd81e03.

**The change**

Written by Manuel Spigolon, on main since 2026-07-05 13:19; first released in v5.10.0.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6753 fix: make hasRequestDecorator/hasReplyDecorator recognize constructor-assigned built-in properties</summary>

<a id="c-cc8d9a3c96"></a>

4 tests notice it, the other 2,521 give the same result as today.

npx ripcord undo 6753

Tests that notice this undo:

- test/decorator-instance-properties.test.js: decorateReply throws FST_ERR_DEC_ALREADY_PRESENT for built-in reply properties
- test/decorator-instance-properties.test.js: decorateRequest throws FST_ERR_DEC_ALREADY_PRESENT for built-in request properties
- test/decorator-instance-properties.test.js: hasReplyDecorator returns true for built-in constructor-assigned reply properties
- test/decorator-instance-properties.test.js: hasRequestDecorator returns true for built-in constructor-assigned request properties

Also lost: 1 line from 27938ac777 fix: recognize constructor-assigned built-in properties as decorator dependencies (#6892).

#### Read these lines in lib/decorate.js, new in this rollback:

<pre><code>49: function decorateConstructor (konstructor, name, fn, dependencies, builtinDependencies) {
56:   checkDependencies(konstructor, name, dependencies, builtinDependencies)
104: // Constructor-assigned properties are valid dependencies, not decorations.
105: function checkDependencies (instance, name, deps, builtinDependencies = &#91;&#93;) {
115:     if (!checkExistence(instance, deps&#91;i&#93;) &amp;&amp; !builtinDependencies.includes(deps&#91;i&#93;)) {
124:   decorateConstructor(this&#91;kReply&#93;, name, fn, dependencies, &#91;&#39;raw&#39;, &#39;request&#39;, &#39;log&#39;&#93;)
131:   decorateConstructor(this&#91;kRequest&#93;, name, fn, dependencies, &#91;&#39;id&#39;, &#39;params&#39;, &#39;raw&#39;, &#39;query&#39;, &#39;log&#39;, &#39;body&#39;&#93;)</code></pre>

#### Also removed

This undo also takes out 5 lines that are older than the change.

The inspector saw it and had no objection.

- lib/decorate.js:49: function decorateConstructor (konstructor, name, fn, dependencies) {
- lib/decorate.js:56: checkDependencies(konstructor, name, dependencies)
- lib/decorate.js:115: function checkDependencies (instance, name, deps) {
- lib/decorate.js:134: decorateConstructor(this\[kReply\], name, fn, dependencies)
- lib/decorate.js:141: decorateConstructor(this\[kRequest\], name, fn, dependencies)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_f3f2b513c1f8f633; 12 tool calls; 2 refused; 2 min; estimated $0.08.

> Tirion's words, not checked by us: "Removed built-in decorator recognition, duplicate guards, property sets, and the helper from the three allowed files, while retaining built-in dependency validation separately. The tricky part was separating those behaviors; tests were untouched and nothing was committed. Verification was blocked by the Windows sandbox launch failure, and the existing unmerged test-file state remains. The regression test could not run: the required Windows sandbox failed to launch because its environment exceeded Windows’ size limit, and policy blocked an elevated retry. No test verdict is available."

**What was checked**

Suite: 2513 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 8.

Inspector: no objection.

Git: conflict; conflicts: test/decorator-instance-properties.test.js.

Tested at 2026-12-23 11:10.

A new check takes 44 s.

**Where it is**

Internal name: c-cc8d9a3c96.

Repository: Akashog123/fastify. Change: cc8d9a3c96.

Checks use base: ae312eea4e.

Final commit: b5c18a565a.

Branch: ripcord/undo-cc8d9a3c96.

Trace id: trace_1285b6c6-eb26-4c8c-b343-992618b1efdf.

**The change**

Written by Shaurya Singh, on main since 2026-06-28 13:15; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #167](<https://github.com/Akashog123/fastify/pull/167>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7155 feat(route): identify generated HEAD routes in onRoute</summary>

<a id="c-6c14896e67"></a>

1 test notices it, the other 2,526 give the same result as today.

npx ripcord undo 7155

Tests that notice this undo:

- test/route.8.test.js: onRoute identifies generated HEAD routes

Also lost: 1 line from 7e0c8febb2 fix(route): apply prefixTrailingSlash to HEAD routes declared explicitly.

Git would write:

lib/route.js:259: if (path === '/' && prefix.length > 0 && !opts.isGeneratedHeadRoute) {

This rollback has:

lib/route.js:259: if (path === '/' && prefix.length > 0 && isFastify !== true) {

#### Read these lines in lib/route.js, new in this rollback:

<pre><code>259:     if (path === &#39;/&#39; &amp;&amp; prefix.length &gt; 0 &amp;&amp; isFastify !== true) {</code></pre>

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_afce6e9960a8bda8; 10 tool calls; 2 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Removed the public property assignment and hook option type, preserving duplicate-HEAD prevention through internal \`isFastify\` information. Only the two allowed files were edited; tests and documents were untouched, with no conflict markers or commit added. Verification was blocked by a Windows sandbox startup error. The route test command could not start: the required Windows sandbox exceeded its environment-value size limit. No test verdict is available."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2518 tests passed; 0 failed; 2 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 11:17.

A new check takes 41 s.

**Where it is**

Internal name: c-6c14896e67.

Repository: Akashog123/fastify. Change: 6c14896e67.

Checks use base: ae312eea4e.

Final commit: 151104eb7b.

Branch: ripcord/undo-6c14896e67.

Trace id: trace_07f04272-f114-4122-8eaa-9d68dfe05365.

**The change**

Written by Matteo Collina, on main since 2026-11-06 14:17; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #168](<https://github.com/Akashog123/fastify/pull/168>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6799 fix: clear socket.\_meta after response to prevent keep-alive leaks</summary>

<a id="c-8b9c07b645"></a>

Given up after 3 attempts. The last one the test file test/hooks.test.js did not end as it does today.

No test is recorded as noticing this undo.

#### Read these lines in lib/reply.js, new in this rollback:

<pre><code>1081:     const { socket } = reply.request.raw
1082:     if (socket?.&#95;meta?.request === reply.request) {</code></pre>

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 4 min: the test file test/hooks.test.js did not end as it does today.

Attempt 2 failed at the full suite after 4 min: the test file test/hooks.test.js did not end as it does today.

Attempt 3 failed at the full suite after 5 min: the test file test/hooks.test.js did not end as it does today.

Tirion: sess_e152786a812915a8, sess_ac14036d0e71602e, sess_7f7517c9f7b530f6; 32 tool calls; 5 refused; 3 min; estimated $0.23.

> Tirion's words, not checked by us: "Resolved lib/reply.js to remove response-finish metadata clearing and its comment while preserving timeout-listener removal, hijack cleanup, and handler timeout/signal cleanup. Only the allowed file changed; no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox launch failure; the existing response tests also conflict with the requested rollback. The hook test command could not start because the required Windows sandbox exceeded its environment-size limit. No test verdict was obtained."

**What was checked**

Suite: 2518 tests passed; 3 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: lib/reply.js.

A new check takes 57 s.

**Where it is**

Internal name: c-8b9c07b645.

Repository: Akashog123/fastify. Change: 8b9c07b645.

Checks use base: ae312eea4e.

Final commit: 7f12282937.

**The change**

Written by Akshat Mehta, on main since 2026-06-19 20:51; first released in v5.9.0.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6774 fix: replace AssertionError with FST_ERR_PLUGIN_DEPENDENCY_NOT_REGISTERED in checkDependencies</summary>

<a id="c-c647de44cc"></a>

10 tests notice it, the other 2,516 give the same result as today.

npx ripcord undo 6774

Tests that notice this undo:

- test/internals/errors.test.js: ensure name and codes of Errors are identical
- test/internals/errors.test.js: Ensure that all errors are in errors.d.ts
- test/internals/errors.test.js: Ensure that all errors are in Errors.md documented
- test/internals/errors.test.js: Ensure that all errors are in Errors.md TOC
- test/internals/errors.test.js: Ensure that non-existing errors are not in errors.d.ts
- and 5 more

#### Read these lines in lib/plugin-utils.js, new in this rollback:

<pre><code>73:     assert(this&#91;kRegisteredPlugins&#93;.indexOf(dependency) &gt; -1, &#96;The dependency &#39;${dependency}&#39; of plugin &#39;${meta.name}&#39; is not registered&#96;)</code></pre>

#### Not restored

lib/plugin-utils.js:73: assert(

lib/plugin-utils.js:74: this\[kRegisteredPlugins\].indexOf(dependency) > -1,

lib/plugin-utils.js:75: \`The dependency '${dependency}' of plugin '${meta.name}' is not registered\`

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 6 min.

Tirion: sess_0a0dd12edef25b23; 10 tool calls; 2 refused; 1 min; estimated $0.09.

> Tirion's words, not checked by us: "Removed the added error definition, import, and type entry, and restored the indexOf-based assertion while preserving later work. Only the three allowed files were edited, with no conflict markers remaining; nothing was committed. Verification was blocked by a Windows sandbox startup failure, so both test commands could not run. Both covering test commands were attempted but could not start because the required Windows sandbox exceeded an environment-size limit; neither produced a test verdict."

**What was checked**

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Recounted: test/internals/errors.test.js:8, 97 became 96.

Recounted: test/internals/plugin.test.js:152, 3 became 1.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 4.

Inspector: no objection.

Git: conflict; conflicts: test/internals/errors.test.js.

Tested at 2026-12-23 11:23.

A new check takes 40 s.

**Where it is**

Internal name: c-c647de44cc.

Repository: Akashog123/fastify. Change: c647de44cc.

Checks use base: ae312eea4e.

Final commit: 936d12e46a.

Branch: ripcord/undo-c647de44cc.

Trace id: trace_17969daa-f928-4f98-98bb-e1b98df2d570.

**The change**

Written by aqu, on main since 2026-06-09 17:57; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #169](<https://github.com/Akashog123/fastify/pull/169>)

</details>

</details>

<details class="card">
<summary>Do not undo: this change fixed a published flaw: #7183 fix(validation): case-normalize header schemas with a registered $id</summary>

<a id="c-728056175a"></a>

Do not undo: this change fixed a published flaw.

Known flaw: GHSA-5qj4-j8jg-phhx or GHSA-389g-gv7q-r4x8 or GHSA-9q9j-q6p8-xq58 (the commit does not say so; our crew matched it with the advisory)

Tests that notice this undo:

- test/schema-validation.test.js: header schema object with a registered $id is case-normalized

Left as it is on purpose: docs/Reference/Validation-and-Serialization.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_4d9c2d42b1b53540; 11 tool calls; 1 refused; 56 s; estimated $0.05.

> Tirion's words, not checked by us: "Removed only the \`$id\`-deletion branch and comment from \`lib/validation.js\`, preserving later behavior and leaving tests and documentation untouched; no conflict markers remain. Verification was blocked by a Windows sandbox startup failure, so the original commit inspection and tests could not run. No commit was made. The covering test command, \`node --test "test/schema-validation.test.js"\`, could not start because the Windows sandbox exceeded an environment-value length limit. Unsandboxed execution was also blocked by workspace policy; no test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 11:29.

A new check takes 40 s.

**Where it is**

Internal name: c-728056175a.

Repository: Akashog123/fastify. Change: 728056175a.

Checks use base: ae312eea4e.

Final commit: f482e4f7a1.

Branch: ripcord/undo-728056175a.

Trace id: trace_52e674be-379f-4045-bcac-98e399d8859c.

**The change**

Written by Matteo Collina, on main since 2026-11-06 14:17; first released in v6.0.0-alpha.7.

Not recorded: inspector text.

[Pull request #170](<https://github.com/Akashog123/fastify/pull/170>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6746 fix: chunk large HTTP/2 buffer replies</summary>

<a id="c-2bf4265b99"></a>

Given up after 3 attempts. The last one the test file test/handler-timeout.test.js did not end as it does today.

Tests that notice this undo:

- test/http2/plain.test.js: http2 large buffer replies can be cancelled without rejecting the next stream

Also lost: 1 line from 13d61c5fda Merge commit from fork.

Also lost: 3 lines from cb07046b8a perf(reply): reuse payload byte length for HTTP/2 chunking (#7366).

#### Read these lines in lib/reply.js, new in this rollback:

<pre><code>660:       if (req.raw?.httpVersionMajor !== 2) {</code></pre>

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 4 min: the test file test/handler-timeout.test.js did not end as it does today.

Attempt 2 failed at the source trace after 3 min: 2 lines of the change were still there, first lib/reply.js:782.

Attempt 3 failed at the full suite after 4 min: the test file test/handler-timeout.test.js did not end as it does today.

Tirion: sess_31c5defd19c03c61, sess_cd0ed51a7a02b001, sess_85113973979c46fb; 34 tool calls; 7 refused; 5 min; estimated $0.34.

> Tirion's words, not checked by us: "Removed the chunking machinery and conflict markers from lib/reply.js only. The tricky part was preserving later trailer handling, response-ending optimization, byte-length corrections, and failClosedOptions. Tests were blocked by a Windows sandbox launch failure; nothing was committed. Verification could not run: the required Windows sandbox failed to launch because its request exceeded the environment-value size limit."

**What was checked**

Suite: 2516 tests passed; 1 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: lib/reply.js, test/http2/plain.test.js.

A new check takes 37 s.

**Where it is**

Internal name: c-2bf4265b99.

Repository: Akashog123/fastify. Change: 2bf4265b99.

Checks use base: ae312eea4e.

Final commit: d9cfcc85e9.

**The change**

Written by Matteo Collina, on main since 2026-06-07 18:49; first released in v5.9.0.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6458 fix: enable diagnostics tracking for async error handlers</summary>

<a id="c-6d202c6203"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6458

Tests that notice this undo:

- test/diagnostics-channel/async-error-handler.test.js: diagnostics channel tracks async operations in async error handlers

Also lost: 2 lines from 75d74e1af7 feat: introduce log controller layer (#6580).

Also lost: 1 line from 8a92f88724 feat: reject body content types missing from route schema (#7095).

#### Read these lines in lib/error-handler.js, new in this rollback:

<pre><code>11:   kLogController</code></pre>

#### Read these lines in lib/handle-request.js, new in this rollback:

<pre><code>18:   kSchemaBodyMediaTypes</code></pre>

#### Read these lines in lib/symbols.js, new in this rollback:

<pre><code>70:   kLogController: Symbol(&#39;fastify.logController&#39;)</code></pre>

#### Not restored

lib/error-handler.js:11: kDisableRequestLogging

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_80c994651d89cc39; 8 tool calls; 2 refused; 1 min; estimated $0.07.

> Tirion's words, not checked by us: "Resolved the three allowed files, removing diagnostics-store support while preserving later logging, media-type checks, response safeguards, and request-handler tracing. No conflict markers remain, and tests were untouched. Verification was blocked by the Windows sandbox startup failure; no commit was made. The diagnostics test could not start: the Windows sandbox request exceeded its environment-value limit, and policy blocked unsandboxed recovery. No test verdict is available."

**What was checked**

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 5.

Inspector: no objection.

Git: conflict; conflicts: lib/error-handler.js, lib/handle-request.js, lib/symbols.js.

Tested at 2026-12-23 11:34.

A new check takes 35 s.

**Where it is**

Internal name: c-6d202c6203.

Repository: Akashog123/fastify. Change: 6d202c6203.

Checks use base: ae312eea4e.

Final commit: 32f7287c4c.

Branch: ripcord/undo-6d202c6203.

Trace id: trace_67b9d15f-7de5-49bf-8498-ce195863cc3f.

**The change**

Written by Alireza Mohagheghi, on main since 2026-05-07 14:16; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #171](<https://github.com/Akashog123/fastify/pull/171>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7124 fix(decorators): evaluate instance getters once in getDecorator</summary>

<a id="c-2a64ae1627"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 7124

Tests that notice this undo:

- test/decorator.test.js: getDecorator should bind the function returned by a getter once
- test/decorator.test.js: getDecorator should evaluate a getter once

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_54db9197c4d47288; 8 tool calls; 1 refused; 1 min; estimated $0.04.

> Tirion's words, not checked by us: "Restored direct this\[name\] reads in lib/decorate.js, preserving the undeclared check, function binding, and unrelated code; no tests were changed and nothing was committed. Verification was blocked because the required shell sandbox could not start, so neither the commit inspection nor decorator tests ran. The decorator tests could not run because the required Windows sandbox failed to start: its environment value exceeded the 32,766-character limit. Verification remains incomplete."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 3.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 11:39.

A new check takes 36 s.

**Where it is**

Internal name: c-2a64ae1627.

Repository: Akashog123/fastify. Change: 2a64ae1627.

Checks use base: ae312eea4e.

Final commit: 5c096e65a3.

Branch: ripcord/undo-2a64ae1627.

Trace id: trace_f4f97549-13c3-477b-b349-884882bbd9de.

**The change**

Written by SHOAIB UL HAQ, on main since 2026-10-24 21:58; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #172](<https://github.com/Akashog123/fastify/pull/172>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6684 fix: guard forwarded host and protocol on socket presence</summary>

<a id="c-21b4c3c101"></a>

3 tests notice it, the other 2,522 give the same result as today.

npx ripcord undo 6684

Tests that notice this undo:

- test/internals/request.test.js: Request with trust proxy and null socket does not trust x-forwarded-host/proto
- test/internals/request.test.js: Request with trust proxy and undefined socket does not trust x-forwarded-host/proto
- test/trust-proxy.test.js: trust proxy does not trust x-forwarded-host/proto when socket is null

Also lost: 2 lines from 4a3e325483 perf: read the merged headers once in the trust proxy getters (#7039).

#### Read these lines in lib/request.js, new in this rollback:

<pre><code>128:         if (headers&#91;&#39;x-forwarded-host&#39;&#93; &amp;&amp; socketAddr !== null &amp;&amp; proxyFn(socketAddr, 0)) {
145:         if (headers&#91;&#39;x-forwarded-proto&#39;&#93; &amp;&amp; socketAddr !== null &amp;&amp; proxyFn(socketAddr, 0)) {</code></pre>

#### Not restored

lib/request.js:123: if (this.headers\['x-forwarded-host'\] && socketAddr !== null && proxyFn(socketAddr, 0)) {

lib/request.js:138: if (this.headers\['x-forwarded-proto'\] && socketAddr !== null && proxyFn(socketAddr, 0)) {

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_eb62c3a85c35dee5; 10 tool calls; 2 refused; 1 min; estimated $0.07.

> Tirion's words, not checked by us: "Resolved lib/request.js by restoring socketAddr checks while preserving cached headers and numeric trust-proxy fail-closed behavior. The tricky part was combining both conflict sides without losing later optimizations; no conflict markers remain, and no other files were changed or committed. Tests could not run because the required sandbox failed to start. Verification remains blocked: the test command could not start because the required Windows sandbox exceeded its environment-value size limit. No test verdict was obtained."

**What was checked**

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Recounted: test/internals/request.test.js:541, 2 became 1.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 7.

Inspector: no objection.

Git: conflict; conflicts: lib/request.js.

Tested at 2026-12-23 11:43.

A new check takes 47 s.

**Where it is**

Internal name: c-21b4c3c101.

Repository: Akashog123/fastify. Change: 21b4c3c101.

Checks use base: ae312eea4e.

Final commit: 1b49150212.

Branch: ripcord/undo-21b4c3c101.

Trace id: trace_aea6248e-678e-4dcb-a941-8bd47d382bdc.

**The change**

Written by Matteo Collina, on main since 2026-04-24 12:29; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #174](<https://github.com/Akashog123/fastify/pull/174>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6665 fix(types): allow request.getValidationFunction() to return undefined</summary>

<a id="c-9bbf60978d"></a>

No test notices this undo, and Git has no answer to compare it with.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_320a9e66514f582e; 7 tool calls; 1 refused; 58 s; estimated $0.04.

> Tirion's words, not checked by us: "Removed \`| undefined\` from only the two \`getValidationFunction\` return types in \`types/request.d.ts\`, preserving later declarations, security guidance, and tests. No commit was made; verification was limited because the required sandbox failed to start Git inspection and lint commands. Lint could not run because the required Windows sandbox failed to start: its command environment exceeded the 32,766-character limit. No build or test verdict is available."

**What was checked**

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

Inspector: no objection.

Git: conflict; conflicts: test/types/request.test-d.ts.

Tested at 2026-12-23 11:43.

A new check takes 40 s.

**Where it is**

Internal name: c-9bbf60978d.

Repository: Akashog123/fastify. Change: 9bbf60978d.

Checks use base: ae312eea4e.

Final commit: 73fa6e2e67.

Branch: ripcord/undo-9bbf60978d.

Trace id: trace_ec30def6-6373-4088-be0f-ef54b08280a4.

**The change**

Written by Trivikram Kamat, on main since 2026-04-23 15:50; first released in v5.9.0.

Not recorded: inspector text, SonarQube new lines.

[Pull request #173](<https://github.com/Akashog123/fastify/pull/173>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: 5c1f3935e4 fix(types): add logSerializers to RouteShorthandOptions</summary>

<a id="c-5c1f3935e4"></a>

It is identical to Git’s undo.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_78cd3df5e6e60f0a; 7 tool calls; 2 refused; 49 s; estimated $0.03.

> Tirion's words, not checked by us: "Removed only \`logSerializers\` from \`types/route.d.ts\`, preserving \`logLevel\` and all neighboring declarations; no tests were changed and nothing was committed. The diff confirms one deletion in the allowed file, but sandbox startup failures prevented commit inspection and lint verification. Lint could not run because the required Windows sandbox failed to start; the workspace hook also denied elevated execution."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 11:47.

A new check takes 39 s.

**Where it is**

Internal name: c-5c1f3935e4.

Repository: Akashog123/fastify. Change: 5c1f3935e4.

Checks use base: ae312eea4e.

Final commit: 85c6061609.

Branch: ripcord/undo-5c1f3935e4.

Trace id: trace_3cd15dcb-c854-4a62-9b75-2facd0759e5c.

**The change**

Written by Ruben Pari, on main since 2026-10-24 15:58; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #175](<https://github.com/Akashog123/fastify/pull/175>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6685 fix: use ContentType parser for response schema lookup</summary>

<a id="c-c06fc06d33"></a>

Given up after 2 attempts. Each one was refused because 1 line of the change was still there, first lib/schemas.js:4.

No test is recorded as noticing this undo.

Also lost: 3 lines from 585daad3c6 feat!: fail closed when a response content type is not declared in the content map (#7132).

Also lost: 6 lines from 6c69050523 perf: defer ContentType parsing in getSchemaSerializer until needed (#6692).

Also lost: 3 lines from 97d10c26a3 perf: reuse cached content types for response serialization (#6854).

#### Read these lines in lib/schemas.js, new in this rollback:

<pre><code>244:       return getContentSerializer(responseSchemaDef&#91;statusCode&#93;, mediaName, statusCode, failClosed)
252:       return getContentSerializer(responseSchemaDef&#91;fallbackStatusCode&#93;, mediaName, fallbackStatusCode, failClosed)
260:       return getContentSerializer(responseSchemaDef.default, mediaName, &#39;default&#39;, failClosed)</code></pre>

#### Not restored

lib/schemas.js:152: if (responseSchemaDef\[statusCode\]\[mediaName\]) {

lib/schemas.js:153: return responseSchemaDef\[statusCode\]\[mediaName\]

lib/schemas.js:169: if (responseSchemaDef\[fallbackStatusCode\]\[mediaName\]) {

lib/schemas.js:170: return responseSchemaDef\[fallbackStatusCode\]\[mediaName\]

lib/schemas.js:186: if (responseSchemaDef.default\[mediaName\]) {

lib/schemas.js:187: return responseSchemaDef.default\[mediaName\]

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 3 min: 1 line of the change was still there, first lib/schemas.js:4.

Attempt 2 failed at the source trace after 10 min: 1 line of the change was still there, first lib/schemas.js:4.

Tirion: sess_d6a1249a80fe6d66, sess_a62cab9413639a6f; 21 tool calls; 4 refused; 2 min; estimated $0.21.

> Tirion's words, not checked by us: "Changed only lib/schemas.js, restoring truthy Content-Type guards and semicolon-split matching in all three branches while preserving later safety handling and normalization. The conflict required combining both sides; tests remain untouched, but verification was blocked by the Windows sandbox startup failure. No commit was made. Verification could not run: the Windows sandbox failed before launching the test command because an environment value exceeded its size limit."

**What was checked**

Trace: 1 line of the original source change left.

Git: conflict; conflicts: lib/schemas.js, test/schema-serialization.test.js.

**Where it is**

Internal name: c-c06fc06d33.

Repository: Akashog123/fastify. Change: c06fc06d33.

Checks use base: ae312eea4e.

Final commit: 60a0692fbd.

**The change**

Written by Ulises Gascón, on main since 2026-04-22 01:31; first released in v5.9.0.

Not recorded: SonarQube, suite, inspector, branch, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6523 fix: validate invalid route logLevel at registration</summary>

<a id="c-2ae3e1d734"></a>

10 tests notice it, the other 2,515 give the same result as today.

npx ripcord undo 6523

Tests that notice this undo:

- test/internals/errors.test.js: ensure name and codes of Errors are identical
- test/internals/errors.test.js: Ensure that all errors are in errors.d.ts
- test/internals/errors.test.js: Ensure that all errors are in Errors.md documented
- test/internals/errors.test.js: Ensure that all errors are in Errors.md TOC
- test/internals/errors.test.js: Ensure that non-existing errors are not in errors.d.ts
- and 5 more

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 6 min.

Tirion: sess_ac11cb48d4ce374c; 9 tool calls; 1 refused; 1 min; estimated $0.10.

> Tirion's words, not checked by us: "Removed the route logLevel validation, helper, import, and error/type entry only from the three allowed files, preserving the fallback and later work. No conflict markers remain in those files; nothing was committed. Verification was blocked by a Windows sandbox startup error, so tests could not run. The covering test could not run: the required Windows sandbox failed to start because its environment value exceeded Windows’ length limit. No test verdict is available."

**What was checked**

Suite: 2518 tests passed; 0 failed; 0 known red; 6 skipped.

Recounted: test/internals/errors.test.js:8, 97 became 96.

Recounted: test/logger/options.test.js:13, 18 became 16.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: conflict; conflicts: test/internals/errors.test.js.

Tested at 2026-12-23 11:53.

A new check takes 38 s.

**Where it is**

Internal name: c-2ae3e1d734.

Repository: Akashog123/fastify. Change: 2ae3e1d734.

Checks use base: ae312eea4e.

Final commit: 7fa4b70156.

Branch: ripcord/undo-2ae3e1d734.

Trace id: trace_f2378ad6-e3c1-4a15-891c-b707f15eaad4.

**The change**

Written by Max Petrusenko, on main since 2026-04-21 15:08; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #177](<https://github.com/Akashog123/fastify/pull/177>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #6842 fix(types): allow socket path strings in addresses</summary>

<a id="c-ce41dc0fbb"></a>

It is identical to Git’s undo.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_7941b18beb0db146; 8 tool calls; 2 refused; 53 s; estimated $0.03.

> Tirion's words, not checked by us: "Restored addresses() to return AddressInfo\[\] in types/instance.d.ts; only that declaration changed, leaving tests and unrelated work untouched. Verification was blocked by a sandbox startup failure, and nothing was committed. Lint could not run because the required Windows sandbox failed to start: its environment exceeded the 32,766-character limit. Unsandboxed recovery was also denied by workspace policy."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 11:53.

A new check takes 36 s.

**Where it is**

Internal name: c-ce41dc0fbb.

Repository: Akashog123/fastify. Change: ce41dc0fbb.

Checks use base: ae312eea4e.

Final commit: 0ad1abe90f.

Branch: ripcord/undo-ce41dc0fbb.

Trace id: trace_4a2165ad-27ef-48fc-9a68-5cf04d3bed67.

**The change**

Written by Ram, on main since 2026-10-22 06:00; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #176](<https://github.com/Akashog123/fastify/pull/176>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6653 feat: add request.mediaType</summary>

<a id="c-890ab7578f"></a>

4 tests notice it, the other 2,521 give the same result as today.

npx ripcord undo 6653

Tests that notice this undo:

- test/request-media-type.test.js: request.mediaType should match the content-type header
- test/request-media-type.test.js: request.mediaType should strip the charset parameter
- test/request-media-type.test.js: request.mediaType should strip the space
- test/request-media-type.test.js: request.mediaType supported in hooks

Also lost: 1 line from 4965daceab perf: cache parsed ContentType objects in ContentTypeParser (#6694).

Also lost: 1 line from 6d202c6203 fix: enable diagnostics tracking for async error handlers (#6458).

Also lost: 3 lines from 6f63ce9324 fix: use ContentType to detect \`json\` and \`charset\` in reply.send (#6830).

Also lost: 1 line from 823281459d feat!: normalize body and response schema content type keys (#7388).

Also lost: 3 lines from 8a92f88724 feat: reject body content types missing from route schema (#7095).

#### Read these lines in lib/handle-request.js, new in this rollback:

<pre><code>83:     const contentType = ContentType.from(ctHeader)</code></pre>

#### Read these lines in lib/validation.js, new in this rollback:

<pre><code>340:         // &#96;type/subtype&#96;, without parameters), the form used for body matching.
444:       const mediaType = getEssenceMediaType(request.headers?.&#91;&#39;content-type&#39;&#93;)
445:       if (mediaType !== &#39;&#39;) {</code></pre>

#### Not restored

lib/handle-request.js:54: const contentType = new ContentType(ctHeader)

lib/handle-request.js:55: if (contentType.isValid === false) {

lib/validation.js:165: // TODO: add request.contentType and reuse it here

lib/validation.js:166: const contentType = getEssenceMediaType(request.headers\['content-type'\])

lib/validation.js:167: const contentSchema = context\[bodySchema\]\[contentType\]

Left as it is on purpose: docs/Reference/Request.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 5 min: broke 2 tests of #7095, "validate skips a body without a matching content-type schema".

Attempt 2 passed all checks in 6 min.

Tirion: sess_1408147a63ac7144, sess_f76156b305136063; 21 tool calls; 4 refused; 3 min; estimated $0.40.

> Tirion's words, not checked by us: "Removed request.mediaType and per-request caching, resolving source conflicts while preserving later schema enforcement, shared caching, and diagnostics. The tricky validation path now tolerates missing headers and guards schema selection; only allowed files changed, with no conflict markers remaining. Tests could not run because the Windows sandbox failed to start; nothing was committed. Verification remains blocked: the Windows sandbox cannot launch because its generated request exceeds the environment-value size limit. The validation tests were attempted but did not execute."

**What was checked**

Suite: 2517 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 14.

Inspector: no objection.

Git: conflict; conflicts: lib/handle-request.js, lib/request.js, lib/validation.js, test/schema-validation.test.js.

Tested at 2026-12-23 12:05.

A new check takes 35 s.

**Where it is**

Internal name: c-890ab7578f.

Repository: Akashog123/fastify. Change: 890ab7578f.

Checks use base: ae312eea4e.

Final commit: 6bc51e3597.

Branch: ripcord/undo-890ab7578f.

Trace id: trace_4dcf76de-64dd-4af8-901d-22e69f28936a.

**The change**

Written by KaKa, on main since 2026-04-14 22:11; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #179](<https://github.com/Akashog123/fastify/pull/179>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 3ce3ae6752 Merge commit from fork</summary>

<a id="c-3ce3ae6752"></a>



Known flaw: the one this security fix closed (GitHub merged it from a private advisory fork)

No test is recorded as noticing this undo.

#### Not restored

lib/validation.js:272: return header.split(/\[ ;\]/, 1)\[0\].trim().toLowerCase()

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_b3568f93dc9d45df; 8 tool calls; 2 refused; 56 s; estimated $0.06.

> Tirion's words, not checked by us: "Resolved only lib/validation.js by removing the conflict block without restoring the obsolete helper, preserving later validation behavior. No conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup failure, so tests could not run. The schema-validation tests could not run because the required Windows sandbox failed to start: its request exceeded the environment-value size limit. Unsandboxed execution was also denied by workspace policy."

**What was checked**

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: conflict; conflicts: lib/validation.js.

Tested at 2026-12-23 11:59.

A new check takes 36 s.

**Where it is**

Internal name: c-3ce3ae6752.

Repository: Akashog123/fastify. Change: 3ce3ae6752.

Checks use base: ae312eea4e.

Final commit: d399e0d29b.

Branch: ripcord/undo-3ce3ae6752.

Trace id: trace_83652095-93c0-47ec-a5a1-209399627528.

**The change**

Written by Matteo Collina, on main since 2026-04-14 17:25; first released in v5.8.5.

Not recorded: inspector text.

[Pull request #178](<https://github.com/Akashog123/fastify/pull/178>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7121 feat(hooks): support disposables in onClose hook</summary>

<a id="c-5d4c23352d"></a>

8 tests notice it, the other 2,517 give the same result as today.

npx ripcord undo 7121

Tests that notice this undo:

- test/close-disposable.test.js: addHook onClose ignores fulfillment value from Symbol.asyncDispose
- test/close-disposable.test.js: addHook onClose prefers Symbol.asyncDispose over Symbol.dispose when both are present
- test/close-disposable.test.js: addHook onClose propagates rejection from Symbol.asyncDispose
- test/close-disposable.test.js: addHook onClose propagates thrown error from Symbol.dispose
- test/close-disposable.test.js: addHook onClose respects plugin execution order for disposables
- and 3 more

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_1a0c6ac13f899b97; 11 tool calls; 3 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Removed the disposable-hook adapters, conversion branch, and type overload from only the two allowed files, preserving ordinary hooks and instance disposal support. Tests and documentation were untouched, and no conflict markers remain. Verification was blocked by a Windows sandbox launch error, so tests could not run. The test command could not start: the required Windows sandbox exceeded its environment-value length limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2511 tests passed; 1 failed; 1 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 12:05.

A new check takes 33 s.

**Where it is**

Internal name: c-5d4c23352d.

Repository: Akashog123/fastify. Change: 5d4c23352d.

Checks use base: ae312eea4e.

Final commit: db86d9ba41.

Branch: ripcord/undo-5d4c23352d.

Trace id: trace_c1c541c4-f981-44de-bf9d-b03b2316b8ad.

**The change**

Written by Prakhar Pathak, on main since 2026-10-21 15:32; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #180](<https://github.com/Akashog123/fastify/pull/180>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6613 fix: restore trustProxy function for number and string types, add null check for socketAddr</summary>

<a id="c-8dee9be05e"></a>

Given up after 2 attempts. Each one had to edit a test line of later work (test/trust-proxy.test.js:257), which the crew may not do.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the target checks after 3 min: had to edit a test line of later work (test/trust-proxy.test.js:257).

Attempt 2 failed at the target checks after 3 min: had to edit a test line of later work (test/trust-proxy.test.js:257).

Tirion: sess_692e59bc28b47ae0, sess_5b97dafd6bd8905a; 17 tool calls; 3 refused; 2 min; estimated $0.16.

> Tirion's words, not checked by us: "Resolved lib/request.js, restoring null-\[omitted\] trust wrappers while preserving numeric fail-closed behavior and later socket/header safeguards, the key conflict trap. Tests remain unchanged, no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup error. The trust-proxy test command could not run: the required Windows sandbox failed to start because its environment value exceeded the 32,766-character limit. No test verdict is available."

**What was checked**

Git: conflict; conflicts: lib/request.js, test/trust-proxy.test.js.

**Where it is**

Internal name: c-8dee9be05e.

Repository: Akashog123/fastify. Change: 8dee9be05e.

Checks use base: ae312eea4e.

**The change**

Written by Matteo Collina, on main since 2026-03-29 05:10; first released in v5.8.5.

Not recorded: SonarQube, suite, inspector, trace, branch, final commit, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6603 Fix port parsing</summary>

<a id="c-39f0f24233"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6603

Tests that notice this undo:

- test/request-port.test.js: .port parses port correctly

Also lost: 2 lines from 05869c5cca perf(request): hoist port regex to module level (#7110).

javascript:S7773: Prefer \`Number.parseInt\` over \`parseInt\`. (lib/request.js:267)

javascript:S7773: Prefer \`Number.isNaN\` over \`isNaN\`. (lib/request.js:268)

javascript:S7773: Prefer \`Number.parseInt\` over \`parseInt\`. (lib/request.js:273)

javascript:S7773: Prefer \`Number.isNaN\` over \`isNaN\`. (lib/request.js:274)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_4571316356487cd9; 9 tool calls; 2 refused; 47 s; estimated $0.05.

> Tirion's words, not checked by us: "Restored the complete host-first port getter and removed PORT_REGEX in lib/request.js, preserving later behavior and leaving tests untouched. No conflict markers remain, and nothing was committed. Verification was blocked by the Windows sandbox startup failure. The port test command could not run because the required Windows sandbox failed to start; the workspace hook also forbids running outside it. No test verdict is available."

**What was checked**

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 12.

Inspector: no objection.

Git: conflict; conflicts: lib/request.js.

Tested at 2026-12-23 12:08.

A new check takes 38 s.

**Where it is**

Internal name: c-39f0f24233.

Repository: Akashog123/fastify. Change: 39f0f24233.

Checks use base: ae312eea4e.

Final commit: c976093c23.

Branch: ripcord/undo-39f0f24233.

Trace id: trace_cf969d26-89c5-409b-95f8-86392869caae.

**The change**

Written by James Sumners, on main since 2026-03-23 16:55; first released in v5.8.5.

Not recorded: inspector text.

[Pull request #181](<https://github.com/Akashog123/fastify/pull/181>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7057 perf!: create default validation errors without a stack trace</summary>

<a id="c-2cbb98e25f"></a>

11 tests notice it, the other 2,514 give the same result as today.

npx ripcord undo 7057

Tests that notice this undo:

- test/internals/errors.test.js: FST_ERR_BAD_URL
- test/internals/errors.test.js: FST_ERR_CTP_BODY_TOO_LARGE
- test/internals/errors.test.js: FST_ERR_CTP_EMPTY_JSON_BODY
- test/internals/errors.test.js: FST_ERR_CTP_INVALID_CONTENT_LENGTH
- test/internals/errors.test.js: FST_ERR_CTP_INVALID_JSON_BODY
- and 6 more

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_da766592c6a0c67f; 8 tool calls; 2 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Restored plain validation Errors and stack traces for all nine request error constructors, preserving later work and editing only the two allowed files. No conflict markers remain; nothing was committed. Verification was blocked by the Windows sandbox startup failure, so tests could not run. The covering test could not run because the required Windows sandbox failed to start: its environment value exceeded Windows’ 32,766-character limit. An unsandboxed retry was also denied by workspace policy."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Recounted: test/internals/errors.test.js:174, 6 became 5.

Recounted: test/internals/errors.test.js:184, 6 became 5.

Recounted: test/internals/errors.test.js:194, 6 became 5.

Recounted: test/internals/errors.test.js:204, 6 became 5.

Recounted: test/internals/errors.test.js:214, 6 became 5.

Recounted: test/internals/errors.test.js:654, 6 became 5.

Recounted: test/internals/errors.test.js:664, 6 became 5.

Recounted: test/internals/errors.test.js:814, 6 became 5.

Recounted: test/internals/errors.test.js:944, 6 became 5.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 20.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 12:13.

A new check takes 49 s.

**Where it is**

Internal name: c-2cbb98e25f.

Repository: Akashog123/fastify. Change: 2cbb98e25f.

Checks use base: ae312eea4e.

Final commit: 76ad312918.

Branch: ripcord/undo-2cbb98e25f.

Trace id: trace_f18d3747-d6fe-47d8-bfdc-5a74f0597c70.

**The change**

Written by Gürgün Dayıoğlu, on main since 2026-10-18 20:31; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #182](<https://github.com/Akashog123/fastify/pull/182>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 4e1db5bd00 fix: gate host and protocol getters on proxy trust function</summary>

<a id="c-4e1db5bd00"></a>



Known flaw: GHSA-444r-cwp2-x5xf

Tests that notice this undo:

- test/trust-proxy.test.js: trust proxy ignores forwarded headers from untrusted connections

Also lost: 2 lines from 4a3e325483 perf: read the merged headers once in the trust proxy getters (#7039).

#### Read these lines in lib/request.js, new in this rollback:

<pre><code>128:         if (headers&#91;&#39;x-forwarded-host&#39;&#93; &amp;&amp; socket != null &amp;&amp; typeof trustProxy !== &#39;number&#39;) {
129:           // Preserve trust-function observation without gating forwarded headers.
130:           proxyFn?.(socket.remoteAddress, 0)
147:         if (headers&#91;&#39;x-forwarded-proto&#39;&#93; &amp;&amp; socket != null &amp;&amp; typeof trustProxy !== &#39;number&#39;) {
148:           // Preserve trust-function observation without gating forwarded headers.
149:           proxyFn?.(socket.remoteAddress, 0)</code></pre>

#### Not restored

lib/request.js:120: if (this.ip !== undefined && this.headers\['x-forwarded-host'\]) {

lib/request.js:134: if (this.headers\['x-forwarded-proto'\]) {

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 4 min: broke 1 test of #7365, "hostname resolves the trusted host once per read".

Attempt 2 failed at the full suite after 4 min: broke 1 test of #7365, "hostname resolves the trusted host once per read" and 3 of af079bd4c6.

Attempt 3 passed all checks in 5 min.

Tirion: sess_fee467ca3804dae7, sess_1717d4f77995095a, sess_29faf14923ee7617; 26 tool calls; 5 refused; 4 min; estimated $0.23.

> Tirion's words, not checked by us: "Resolved only lib/request.js, removing trust-result gating while preserving numeric fail-closed behavior, socket safeguards, and single-read optimizations; no conflict markers remain and nothing was committed. The tricky overlap was preserving trust-function observation without using its result as a gate; tests could not run because sandbox startup failed. Verification remains blocked: the test command never started because the Windows sandbox environment exceeded its size limit, and a workspace hook denied the recovery attempt. No test verdict is available."

**What was checked**

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 7.

Inspector: no objection.

Git: conflict; conflicts: lib/request.js, test/trust-proxy.test.js.

Tested at 2026-12-23 12:24.

A new check takes 52 s.

**Where it is**

Internal name: c-4e1db5bd00.

Repository: Akashog123/fastify. Change: 4e1db5bd00.

Checks use base: ae312eea4e.

Final commit: 9f3317e4cf.

Branch: ripcord/undo-4e1db5bd00.

Trace id: trace_64a57abf-5f28-45cb-a072-3cb5a56504fe.

**The change**

Written by TinkAnet, on main since 2026-03-23 15:46; first released in v5.8.3.

Not recorded: inspector text.

[Pull request #185](<https://github.com/Akashog123/fastify/pull/185>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6589 types: Allow port to be null in request type definition</summary>

<a id="c-9cc5187be2"></a>

No test notices this undo, and Git has no answer to compare it with.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_ebc361a7cc8fca7b; 7 tool calls; 2 refused; 54 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored \`FastifyRequest.port\` to \`number\` and removed conflict markers, preserving security comments and later declarations, including \`mediaType\`. Only \`types/request.d.ts\` was edited; nothing was committed. Verification was limited: no conflict markers remain, but sandbox startup failures blocked Git inspection and lint. could not run because the Windows sandbox failed to start: its environment exceeded the size limit. No build or test verdict is available."

**What was checked**

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

Inspector: no objection.

Git: conflict; conflicts: types/request.d.ts, test/types/request.test-d.ts.

Tested at 2026-12-23 12:17.

A new check takes 50 s.

**Where it is**

Internal name: c-9cc5187be2.

Repository: Akashog123/fastify. Change: 9cc5187be2.

Checks use base: ae312eea4e.

Final commit: 5caabf4ecf.

Branch: ripcord/undo-9cc5187be2.

Trace id: trace_96bb8666-7f9e-4869-befd-2ca90bc7557e.

**The change**

Written by Tristan Barlow-Griffin, on main since 2026-03-17 15:03; first released in v5.8.3.

Not recorded: inspector text, SonarQube new lines.

[Pull request #183](<https://github.com/Akashog123/fastify/pull/183>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7118 fix: contain synchronous throws from custom content type parsers</summary>

<a id="c-37df44a421"></a>

3 tests notice it, the other 2,521 give the same result as today.

npx ripcord undo 7118

Tests that notice this undo:

- test/content-parser.test.js: a thrown error with a statusCode is preserved
- test/content-parser.test.js: parseAs string parser
- test/content-parser.test.js: stream-mode parser

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_0228e57dbecb1861; 9 tool calls; 2 refused; 53 s; estimated $0.05.

> Tirion's words, not checked by us: "Removed both parser try/catch blocks, restoring direct \`const result\` assignments while preserving promise handling, async context, and the raw-body reader. Only the allowed file changed; verification was blocked by a Windows sandbox startup error. The parser test command could not run because the Windows sandbox failed to start: its environment exceeded the 32,766-character limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2517 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 12:22.

A new check takes 42 s.

**Where it is**

Internal name: c-37df44a421.

Repository: Akashog123/fastify. Change: 37df44a421.

Checks use base: ae312eea4e.

Final commit: 54b7ff70c1.

Branch: ripcord/undo-37df44a421.

Trace id: trace_fa9b4dce-a49a-46f4-b269-77e027acdd05.

**The change**

Written by YOGESH256, on main since 2026-10-15 16:40; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #184](<https://github.com/Akashog123/fastify/pull/184>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6521 feat: First-class support for handler-level timeouts</summary>

<a id="c-f376f6082b"></a>

We could not do it: Conflict markers remain

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the rewrite after 4 min: Conflict markers remain.

Attempt 2 failed at the rewrite after 2 min: Tirion changed nothing.

Attempt 3 failed at the rewrite after 5 min: Conflict markers remain.

**What was checked**

Git: conflict; conflicts: build/build-validation.js, fastify.js, lib/config-validator.js, lib/context.js, lib/errors.js, lib/reply.js, lib/route.js, types/request.d.ts, test/handler-timeout.test.js, test/internals/errors.test.js, test/types/fastify.test-d.ts, test/types/request.test-d.ts.

**Where it is**

Internal name: c-f376f6082b.

Repository: Akashog123/fastify. Change: f376f6082b.

Checks use base: ae312eea4e.

**The change**

Written by Igor Savin, on main since 2026-02-26 04:25; first released in v5.8.0.

Not recorded: SonarQube, suite, inspector, Tirion, trace, branch, final commit, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>We could not do it: #6514 fix(types): accept async route hooks in shorthand options</summary>

<a id="c-c4a6e78e5d"></a>

No test notices this undo, and Git has no answer to compare it with.

No test is recorded as noticing this undo.

Also lost: 2 lines from 09b4a17a12 fix(types): restore this context in route shorthand hooks (#6975).

Also lost: 40 lines from d26726333f style(types): enforce max line length (#6864).

#### Read these lines in types/route.d.ts, new in this rollback:

<pre><code>73:   onRequest?: onRequestMetaHookHandler&lt;RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig,
74:     NoInfer&lt;SchemaCompiler&gt;, TypeProvider, Logger&gt;
75:     &#124; onRequestMetaHookHandler&lt;RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig,
76:     NoInfer&lt;SchemaCompiler&gt;, TypeProvider, Logger&gt;&#91;&#93;;
77:   preParsing?: preParsingMetaHookHandler&lt;RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig,
78:     NoInfer&lt;SchemaCompiler&gt;, TypeProvider, Logger&gt;
79:     &#124; preParsingMetaHookHandler&lt;RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig,
80:     NoInfer&lt;SchemaCompiler&gt;, TypeProvider, Logger&gt;&#91;&#93;;
81:   preValidation?: preValidationMetaHookHandler&lt;RawServer, RawRequest, RawReply, RouteGeneric,
82:     ContextConfig, NoInfer&lt;SchemaCompiler&gt;, TypeProvider, Logger&gt;
83:     &#124; preValidationMetaHookHandler&lt;RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig,
84:     NoInfer&lt;SchemaCompiler&gt;, TypeProvider, Logger&gt;&#91;&#93;;</code></pre><p>and 28 more</p>

#### Not restored

types/route.d.ts:68: onRequest?: onRequestMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:69: | onRequestMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:70: preParsing?: preParsingMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:71: | preParsingMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:72: preValidation?: preValidationMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:73: | preValidationMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:74: preHandler?: preHandlerMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:75: | preHandlerMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:76: preSerialization?: preSerializationMetaHookHandler\<unknown, RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:77: | preSerializationMetaHookHandler\<unknown, RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:78: onSend?: onSendMetaHookHandler\<unknown, RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:79: | onSendMetaHookHandler\<unknown, RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:80: onResponse?: onResponseMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:81: | onResponseMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:82: onTimeout?: onTimeoutMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:83: | onTimeoutMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:84: onError?: onErrorMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, FastifyError, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:85: | onErrorMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, FastifyError, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

types/route.d.ts:86: onRequestAbort?: onRequestAbortMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>

types/route.d.ts:87: | onRequestAbortMetaHookHandler\<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, NoInfer\<SchemaCompiler>, TypeProvider, Logger>\[\];

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_0a75b71bba88f05a; 9 tool calls; 2 refused; 2 min; estimated $0.10.

> Tirion's words, not checked by us: "Resolved only types/route.d.ts, removing the helper and restoring all ten meta-hook types while preserving later formatting and FastifyBaseLogger usage. No conflict markers remain; tests were untouched and nothing was committed. Verification was limited because the Windows sandbox could not start lint or Git commands. Lint could not run: the required Windows sandbox failed to start because its environment exceeded Windows’ size limit, and policy blocked an unsandboxed retry. Build and type-test verification remain unrun."

**What was checked**

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

Inspector: no objection.

Git: conflict; conflicts: types/route.d.ts, test/types/route.test-d.ts.

Tested at 2026-12-23 12:29.

A new check takes 50 s.

**Where it is**

Internal name: c-c4a6e78e5d.

Repository: Akashog123/fastify. Change: c4a6e78e5d.

Checks use base: ae312eea4e.

Final commit: 50105782e3.

Branch: ripcord/undo-c4a6e78e5d.

Trace id: trace_246e9b35-6a0e-4684-ad62-d009d9f4aff3.

**The change**

Written by Matteo Collina, on main since 2026-02-21 03:38; first released in v5.8.0.

Not recorded: inspector text, SonarQube new lines.

[Pull request #186](<https://github.com/Akashog123/fastify/pull/186>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7089 fix: clamp error statusCode between 400 and 599 with 500 fallback</summary>

<a id="c-9e9f61a6bf"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 7089

Tests that notice this undo:

- test/diagnostics-channel/error-status.test.js: diagnostics channel error event should report 500 for error with statusCode >= 600
- test/reply-error.test.js: Error status code above 599 defaults to 500

Git would write:

lib/error-handler.js:154: statusCode = (statusCode >= 400) ? statusCode : 500

lib/error-status.js:9: const statusCode = err && (err.statusCode || err.status)

This rollback has:

lib/error-handler.js:154: statusCode = statusCode >= 400 ? statusCode : 500

lib/error-status.js:9: const statusCode = err?.statusCode || err?.status

#### Read these lines in lib/error-handler.js, new in this rollback:

<pre><code>154:   statusCode = statusCode &gt;= 400 ? statusCode : 500</code></pre>

#### Read these lines in lib/error-status.js, new in this rollback:

<pre><code>9:     const statusCode = err?.statusCode &#124;&#124; err?.status</code></pre>

#### Not restored

lib/error-handler.js:137: statusCode = (statusCode >= 400) ? statusCode : 500

lib/error-status.js:9: const statusCode = err && (err.statusCode || err.status)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_a98a2bab93117240; 8 tool calls; 2 refused; 1 min; estimated $0.04.

> Tirion's words, not checked by us: "Restored both functions’ distinct original status-selection semantics, preserving later response-safety protections and changing only the two allowed files. No conflict markers remain, and nothing was committed. Verification was blocked by a sandbox startup failure, so tests could not run. The covering test could not start because the required Windows sandbox exceeded its environment-size limit; policy also blocked running outside it. No test verdict is available."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 8.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 12:34.

A new check takes 34 s.

**Where it is**

Internal name: c-9e9f61a6bf.

Repository: Akashog123/fastify. Change: 9e9f61a6bf.

Checks use base: ae312eea4e.

Final commit: a369db5b14.

Branch: ripcord/undo-9e9f61a6bf.

Trace id: trace_16679478-c5a6-4545-94d3-e74d040315e2.

**The change**

Written by Swaraj Jakanoor, on main since 2026-10-15 15:01; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #187](<https://github.com/Akashog123/fastify/pull/187>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6515 fix: avoid mutating shared routerOptions across instances</summary>

<a id="c-b4db85b665"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 6515

Tests that notice this undo:

- test/router-options.test.js: Should allow reusing a routerOptions object across instances
- test/router-options.test.js: Should not mutate user-provided routerOptions object

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_04f1d744725c3de1; 12 tool calls; 2 refused; 59 s; estimated $0.06.

> Tirion's words, not checked by us: "Restored direct use of supplied routerOptions in lib/route.js, preserving later defaults and validated-boolean behavior. Only that file changed; no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup failure, so the tests could not run. The router-options test command could not start because the Windows sandbox exceeded its environment-value length limit; policy also blocked running outside the sandbox. No test verdict is available."

**What was checked**

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: conflict; conflicts: test/router-options.test.js.

Tested at 2026-12-23 12:37.

A new check takes 35 s.

**Where it is**

Internal name: c-b4db85b665.

Repository: Akashog123/fastify. Change: b4db85b665.

Checks use base: ae312eea4e.

Final commit: d1fc32f2aa.

Branch: ripcord/undo-b4db85b665.

Trace id: trace_4f367db8-214e-4486-92ff-0d7b6fd7301a.

**The change**

Written by Matteo Collina, on main since 2026-02-21 03:38; first released in v5.8.0.

Not recorded: inspector text.

[Pull request #188](<https://github.com/Akashog123/fastify/pull/188>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: eb11156396 Merge commit from fork</summary>

<a id="c-eb11156396"></a>



Known flaw: the one this security fix closed (GitHub merged it from a private advisory fork)

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 4 min: the test file test/web-api.test.js did not end as it does today.

Attempt 2 failed at the full suite after 4 min: the test file test/web-api.test.js did not end as it does today.

Tirion: sess_d2de5e2f99fc4574, sess_c8d3432d92d8bafb; 18 tool calls; 3 refused; 2 min; estimated $0.12.

> Tirion's words, not checked by us: "Removed only the WebStream backpressure logic in lib/reply.js, restoring immediate reads while preserving cancellation, errors, completion, and later work; tests were untouched and no conflict markers remain. Verification was blocked by the Windows sandbox startup failure, so the tests could not run. The test command could not start because the required Windows sandbox exceeded its environment-value size limit. No test verdict is available."

**What was checked**

Suite: 2519 tests passed; 2 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: test/web-api.test.js.

A new check takes 43 s.

**Where it is**

Internal name: c-eb11156396.

Repository: Akashog123/fastify. Change: eb11156396.

Checks use base: ae312eea4e.

Final commit: b604ead6a2.

**The change**

Written by Matteo Collina, on main since 2026-02-02 23:22; first released in v5.7.3.

Not recorded: SonarQube, inspector, branch, trace id, test time.



</details>

</details>

<details class="card">
<summary>Tested rollback: #6953 fix(reply): send stream trailers after the stream actually finishes</summary>

<a id="c-a479a7ce59"></a>

2 tests notice it, the other 2,520 give the same result as today.

npx ripcord undo 6953

Tests that notice this undo:

- test/reply-trailers.test.js: send trailers when payload is a pre-ended Readable stream
- test/reply-trailers.test.js: send trailers when payload is a Readable stream

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 2 min: 2 lines of the change were still there, first lib/reply.js:982.

Attempt 2 passed all checks in 3 min.

Tirion: sess_fce6c05cd4a06846, sess_3cc91f37626dd0e7; 19 tool calls; 5 refused; 2 min; estimated $0.10.

> Tirion's words, not checked by us: "Restored the original trailer helper, comments, and unconditional piping in lib/reply.js while preserving later stream handling; no other files changed or commit created. No conflict markers remain, but verification was blocked because the Windows sandbox could not start, so the trailer tests did not run. The trailer test command could not run because the required Windows sandbox failed to start due to an oversized environment value; workspace policy also blocked unsandboxed execution."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2516 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 10.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 12:44.

A new check takes 43 s.

**Where it is**

Internal name: c-a479a7ce59.

Repository: Akashog123/fastify. Change: a479a7ce59.

Checks use base: ae312eea4e.

Final commit: dd07423a94.

Branch: ripcord/undo-a479a7ce59.

Trace id: trace_e83b5df3-5351-42e4-8343-7ad265816a61.

**The change**

Written by Martin, on main since 2026-10-14 13:58; first released in v6.0.0-alpha.6.

Not recorded: inspector text.

[Pull request #189](<https://github.com/Akashog123/fastify/pull/189>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6444 perf: use native WebStream API instead of Readable.fromWeb wrapper</summary>

<a id="c-c89945df8b"></a>

Given up after 3 attempts. The last one was refused because could not trace 1 file (lib/log-controller.js).

No test is recorded as noticing this undo.

Also lost: 2 lines from 75d74e1af7 feat: introduce log controller layer (#6580).

Also lost: 5 lines from 99ebcf0b14 fix(reply): release stream payloads sent after the http2 stream closed (#7343).

Also lost: 1 line from eb0875825a fix(logger): route all internal log lines through LogController (#7243).

Also lost: 11 lines from eb11156396 Merge commit from fork.

Left as it is on purpose: examples/benchmark/webstream.js.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the source trace after 3 min: could not trace 1 file (lib/log-controller.js).

Attempt 2 failed at the source trace after 3 min: 1 line of the change was still there, first lib/reply.js:915.

Attempt 3 failed at the source trace after 2 min: could not trace 1 file (lib/log-controller.js).

Tirion: sess_99188372dceacdfb, sess_f86b9c7acfeb2204, sess_1f7460c0cae0b9a7; 29 tool calls; 6 refused; 4 min; estimated $0.35.

> Tirion's words, not checked by us: "Restored \`Readable.fromWeb\` delegation in \`lib/reply.js\`, removing the native reader pipeline and conflict markers while preserving shared cleanup and later fixes. Only the allowed file changed; nothing was committed. Verification was blocked by a sandbox startup error, so tests could not run. The covering check, \`node --test "test/web-api.test.js"\`, could not start because the required Windows sandbox exceeded its environment-size limit. No test verdict is available."

**What was checked**

Trace: 0 lines of the original source change left.

Git: conflict; conflicts: lib/reply.js, test/web-api.test.js.

**Where it is**

Internal name: c-c89945df8b.

Repository: Akashog123/fastify. Change: c89945df8b.

Checks use base: ae312eea4e.

Final commit: 5f94578582.

**The change**

Written by Matteo Collina, on main since 2026-01-15 17:15; first released in v5.7.0.

Not recorded: SonarQube, suite, inspector, branch, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>We could not do it: #5732 feat: implement conditional request logging</summary>

<a id="c-1b3381e73a"></a>

We could not do it: Conflict markers remain

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the rewrite after 1 min: Tirion changed nothing.

Attempt 2 failed at the rewrite after 2 min: Conflict markers remain.

Attempt 3 failed at the rewrite after 2 min: Conflict markers remain.

**What was checked**

Git: conflict; conflicts: build/build-validation.js, fastify.d.ts, fastify.js, lib/config-validator.js, lib/four-oh-four.js, lib/route.js, types/instance.d.ts, test/logger/logging.test.js, test/router-options.test.js, test/types/fastify.test-d.ts, test/types/instance.test-d.ts.

**Where it is**

Internal name: c-1b3381e73a.

Repository: Akashog123/fastify. Change: 1b3381e73a.

Checks use base: ae312eea4e.

**The change**

Written by Igor Savin, on main since 2026-01-13 13:38; first released in v5.7.0.

Not recorded: SonarQube, suite, inspector, Tirion, trace, branch, final commit, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>Tested rollback: #7068 fix: copy a set-cookie array passed to reply.header instead of storing it</summary>

<a id="c-5c081d4b72"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 7068

Tests that notice this undo:

- test/internals/reply.test.js: reply.header does not mutate a set-cookie array passed by the caller

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_c4b66c6c36c35289; 7 tool calls; 2 refused; 38 s; estimated $0.04.

> Tirion's words, not checked by us: "Removed only the array-copy branch from \`lib/reply.js\`, preserving cookie accumulation and all other code. No tests were changed and no commit was made. Verification was blocked by a Windows sandbox startup error; the diff confirms only the intended four-line deletion. The reply tests could not run: the required Windows sandbox failed to start because its request exceeded an environment-value limit, and policy denied the recovery attempt. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 12:53.

A new check takes 36 s.

**Where it is**

Internal name: c-5c081d4b72.

Repository: Akashog123/fastify. Change: 5c081d4b72.

Checks use base: ae312eea4e.

Final commit: 1ec227b52f.

Branch: ripcord/undo-5c081d4b72.

Trace id: trace_6add071c-0881-493d-a2d4-bbadfc529631.

**The change**

Written by fadi romdhan, on main since 2026-10-08 19:30; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #190](<https://github.com/Akashog123/fastify/pull/190>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6432 fix(types): require send() payload when Reply type is specified</summary>

<a id="c-c02c5f5696"></a>

Given up after 3 attempts. The last one had to edit a test line of later work (test/types/type-provider.tst.ts:482), which the crew may not do.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the target checks after 2 min: had to edit a test line of later work (test/types/type-provider.tst.ts:482).

Attempt 2 failed at the target checks after 2 min: had to edit a test line of later work (test/types/type-provider.tst.ts:485).

Attempt 3 failed at the target checks after 3 min: had to edit a test line of later work (test/types/type-provider.tst.ts:482).

Tirion: sess_f5296d77e1f14b30, sess_3424219041d3fdf7, sess_c3a2723d5bf84857; 26 tool calls; 4 refused; 3 min; estimated $0.36.

> Tirion's words, not checked by us: "Restored the optional send payload while preserving later formatting and leaving all tests untouched; SendArgs and its documentation are absent. No source conflict markers remain, and only the two allowed files differ. Verification was blocked because the required Windows sandbox could not start; no commit was made. ESLint could not run: the required Windows sandbox failed to start because its generated request exceeded the environment-value size limit. No build or test verdict is available."

**What was checked**

Git: conflict; conflicts: types/reply.d.ts, test/types/instance.test-d.ts, test/types/reply.test-d.ts, test/types/type-provider.tst.ts.

**Where it is**

Internal name: c-c02c5f5696.

Repository: Akashog123/fastify. Change: c02c5f5696.

Checks use base: ae312eea4e.

**The change**

Written by Tu Shaokun, on main since 2026-01-03 15:44; first released in v5.7.0.

Not recorded: SonarQube, suite, inspector, trace, branch, final commit, trace id, test time, recheck duration.



</details>

</details>

<details class="card">
<summary>We could not do it: #6392 fix(ts): Align routerOptions defaultRoute types with runtime</summary>

<a id="c-f18cda12d6"></a>

No test notices this undo, and Git has no answer to compare it with.

No test is recorded as noticing this undo.

Also lost: 1 line from 1c49974805 feat: add support of onMaxParamLength (#6716).

Also lost: 1 line from b8cb861f15 refactor!: remove fstdep022 (#6908).

#### Not restored

lib/config-validator.js:6: const schema11 = {"type":"object","additionalProperties":false,"properties":{"connectionTimeout":{"type":"integer","default":0},"keepAliveTimeout":{"type":"integer","default":72000},"forceCloseConnections":{"oneOf":\[{"type":"string","pattern":"idle"},{"type":"boolean"}\]},"maxRequestsPerSocket":{"type":"integer","default":0,"nullable":true},"requestTimeout":{"type":"integer","default":0},"bodyLimit":{"type":"integer","default":1048576},"caseSensitive":{"type":"boolean","default":true},"allowUnsafeRegex":{"type":"boolean","default":false},"http2":{"type":"boolean"},"https":{"if":{"not":{"oneOf":\[{"type":"boolean"},{"type":"null"},{"type":"object","additionalProperties":false,"required":\["allowHTTP1"\],"properties":{"allowHTTP1":{"type":"boolean"}}}\]}},"then":{"setDefaultValue":true}},"ignoreTrailingSlash":{"type":"boolean","default":false},"ignoreDuplicateSlashes":{"type":"boolean","default":false},"disableRequestLogging":{"type":"boolean","default":false},"maxParamLength":{"type":"integer","default":100},"onProtoPoisoning":{"type":"string","default":"error"},"onConstructorPoisoning":{"type":"string","default":"error"},"pluginTimeout":{"type":"integer","default":10000},"requestIdHeader":{"anyOf":\[{"type":"boolean"},{"type":"string"}\],"default":false},"requestIdLogLabel":{"type":"string","default":"reqId"},"http2SessionTimeout":{"type":"integer","default":72000},"exposeHeadRoutes":{"type":"boolean","default":true},"useSemicolonDelimiter":{"type":"boolean","default":false},"routerOptions":{"type":"object","additionalProperties":false,"properties":{"ignoreTrailingSlash":{"type":"boolean","default":false},"ignoreDuplicateSlashes":{"type":"boolean","default":false},"maxParamLength":{"type":"integer","default":100},"allowUnsafeRegex":{"type":"boolean","default":false},"useSemicolonDelimiter":{"type":"boolean","default":false}}},"constraints":{"type":"object","additionalProperties":{"type":"object","required":\["name","storage","validate","deriveConstraint"\],"additionalProperties":true,"properties":{"name":{"type":"string"},"storage":{},"validate":{},"deriveConstraint":{}}}}}};

lib/config-validator.js:1026: for(const key2 in data23){

lib/config-validator.js:1027: if(!(((((key2 === "ignoreTrailingSlash") || (key2 === "ignoreDuplicateSlashes")) || (key2 === "maxParamLength")) || (key2 === "allowUnsafeRegex")) || (key2 === "useSemicolonDelimiter"))){

lib/config-validator.js:1028: delete data23\[key2\];

lib/config-validator.js:1031: if(\_errs71 === errors){

lib/config-validator.js:1177: for(const key3 in data29){

lib/config-validator.js:1178: let data30 = data29\[key3\];

lib/config-validator.js:1184: validate10.errors = \[{instancePath:instancePath+"/constraints/" + key3.replace(/\~/g, "\~0").replace(/\\//g, "\~1"),schemaPath:"#/properties/constraints/additionalProperties/required",keyword:"required",params:{missingProperty: missing1},message:"must have required property '"+missing1+"'"}\];

lib/config-validator.js:1201: validate10.errors = \[{instancePath:instancePath+"/constraints/" + key3.replace(/\~/g, "\~0").replace(/\\//g, "\~1")+"/name",schemaPath:"#/properties/constraints/additionalProperties/properties/name/type",keyword:"type",params:{type: "string"},message:"must be string"}\];

lib/config-validator.js:1216: validate10.errors = \[{instancePath:instancePath+"/constraints/" + key3.replace(/\~/g, "\~0").replace(/\\//g, "\~1"),schemaPath:"#/properties/constraints/additionalProperties/type",keyword:"type",params:{type: "object"},message:"must be object"}\];

Left as it is on purpose: docs/Reference/Server.md.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the target checks after 3 min: had to edit a test line of later work (test/router-options.test.js:851).

Attempt 2 passed all checks in 6 min.

Tirion: sess_ccc2f42630d8a5d5, sess_3637bcb0aaa7adb4; 27 tool calls; 4 refused; 4 min; estimated $0.51.

> Tirion's words, not checked by us: "Restored explicit router-option types and resolved source conflicts, preserving later typing and validation work; tests and documentation remain untouched. The difficult part was preserving the refactored validator rather than reversing it wholesale. Verification was blocked by sandbox startup failures; nothing was committed. Checks could not run: the required Windows sandbox failed to start because its environment exceeded the Windows size limit. No test verdict was obtained."

**What was checked**

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Recounted: test/issue-4959.test.js:74, 50 became 5.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 8.

Inspector: no objection.

Git: conflict; conflicts: fastify.d.ts, lib/config-validator.js, test/router-options.test.js, test/types/instance.test-d.ts.

Tested at 2026-12-23 13:03.

A new check takes 39 s.

**Where it is**

Internal name: c-f18cda12d6.

Repository: Akashog123/fastify. Change: f18cda12d6.

Checks use base: ae312eea4e.

Final commit: 1d26102675.

Branch: ripcord/undo-f18cda12d6.

Trace id: trace_376912a0-9988-4e45-9c93-871849ffda69.

**The change**

Written by Ankan Misra, on main since 2026-01-02 22:09; first released in v5.7.0.

Not recorded: inspector text.

[Pull request #192](<https://github.com/Akashog123/fastify/pull/192>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7054 fix: resolve reply.mediaType from raw response headers</summary>

<a id="c-19d5be0daf"></a>

2 tests notice it, the other 2,522 give the same result as today.

npx ripcord undo 7054

Tests that notice this undo:

- test/reply-media-type.test.js: reply.mediaType should match case-insensitive content-type set via raw.setHeader
- test/reply-media-type.test.js: reply.mediaType should match the content-type set via raw.setHeader

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_2198a963b76ca6c2; 7 tool calls; 1 refused; 43 s; estimated $0.05.

> Tirion's words, not checked by us: "Restored only the mediaType getter’s internal-header lookup in lib/reply.js, preserving normalization and all other header handling; tests remain untouched, and no conflict markers remain. Verification was blocked by a sandbox startup failure, so tests could not run; nothing was committed. Tests could not run because the Windows sandbox failed to start; the recovery attempt was also denied by workspace policy."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2518 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:03.

A new check takes 37 s.

**Where it is**

Internal name: c-19d5be0daf.

Repository: Akashog123/fastify. Change: 19d5be0daf.

Checks use base: ae312eea4e.

Final commit: 66d502a33c.

Branch: ripcord/undo-19d5be0daf.

Trace id: trace_2f9ec6c8-a0bc-49fc-81fa-bffd70022ea6.

**The change**

Written by agustin18, on main since 2026-09-29 15:10; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #191](<https://github.com/Akashog123/fastify/pull/191>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6420 fix: use JSON.stringify in onBadUrl for proper escaping</summary>

<a id="c-79ab8e9564"></a>

No test notices this undo, and Git has no answer to compare it with.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_33df7773d732ba94; 14 tool calls; 2 refused; 1 min; estimated $0.11.

> Tirion's words, not checked by us: "Restored the interpolated JSON template and body.length only in fastify.js, preserving later routing work and all tests; no conflict markers remain. Verification was blocked by the Windows sandbox startup error, so tests could not run. No commit was made. The covering test command, node --test "test/404s.test.js", could not start because the required Windows sandbox exceeded its environment-value size limit. No test verdict is available."

**What was checked**

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: conflict; conflicts: test/404s.test.js.

Tested at 2026-12-23 13:08.

A new check takes 51 s.

**Where it is**

Internal name: c-79ab8e9564.

Repository: Akashog123/fastify. Change: 79ab8e9564.

Checks use base: ae312eea4e.

Final commit: fbfa087f08.

Branch: ripcord/undo-79ab8e9564.

Trace id: trace_85b61173-5815-4d89-a3b0-e3ff09228724.

**The change**

Written by Matteo Collina, on main since 2025-12-23 23:51; first released in v5.7.0.

Not recorded: inspector text.

[Pull request #193](<https://github.com/Akashog123/fastify/pull/193>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7001 fix: omit absent compileSerializationSchema metadata instead of passing null</summary>

<a id="c-c3051e5b60"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 7001

Tests that notice this undo:

- test/internals/reply-serialize.test.js: Reply#compileSerializationSchema omits absent metadata instead of passing null

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_122e6bbf5cc63849; 9 tool calls; 2 refused; 53 s; estimated $0.05.

> Tirion's words, not checked by us: "Restored null defaults for both metadata arguments in lib/reply.js, preserving later cache logic and all other code; no tests were edited and nothing was committed. Only that one line changed, but verification was blocked by a Windows sandbox startup error. The serialization test command could not start: the required Windows sandbox rejected an oversized environment value. No test verdict was obtained."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:09.

A new check takes 53 s.

**Where it is**

Internal name: c-c3051e5b60.

Repository: Akashog123/fastify. Change: c3051e5b60.

Checks use base: ae312eea4e.

Final commit: 737cfffe51.

Branch: ripcord/undo-c3051e5b60.

Trace id: trace_84d45059-99e5-4389-b226-2dbf64bac153.

**The change**

Written by Miodrag Obradovic, on main since 2026-09-26 22:02; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #194](<https://github.com/Akashog123/fastify/pull/194>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7056 perf: avoid resetting the level of request child loggers</summary>

<a id="c-2e3ebc5f98"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 7056

Tests that notice this undo:

- test/child-logger-factory.test.js: request child loggers only receive a level when the route sets one

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_0bcf933cfe21037b; 7 tool calls; 1 refused; 48 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored unconditional \`level: context.logLevel\` in \`lib/route.js\`, preserving serializers, logger creation, the null-logger fast path, and shutdown load-shedding. Only that file changed; tests remained untouched, no conflict markers remain, and nothing was committed. Verification was blocked because the required Windows sandbox could not start. The covering test could not run: the required Windows sandbox failed to start because its request exceeded the environment-value size limit. No test verdict was obtained."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:16.

A new check takes 47 s.

**Where it is**

Internal name: c-2e3ebc5f98.

Repository: Akashog123/fastify. Change: 2e3ebc5f98.

Checks use base: ae312eea4e.

Final commit: 1311c79f6a.

Branch: ripcord/undo-2e3ebc5f98.

Trace id: trace_93ccf32c-d396-4b08-9888-461db73d4910.

**The change**

Written by Gürgün Dayıoğlu, on main since 2026-09-26 21:35; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #196](<https://github.com/Akashog123/fastify/pull/196>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #6975 fix(types): restore this context in route shorthand hooks</summary>

<a id="c-09b4a17a12"></a>

It is identical to Git’s undo.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_ad757fb3f6d4ace1; 9 tool calls; 2 refused; 53 s; estimated $0.05.

> Tirion's words, not checked by us: "Restored RouteShorthandHook without explicit this forwarding, preserving return-type widening and all other declarations. Only types/route.d.ts changed; tests were untouched and nothing was committed. Verification was blocked by the Windows sandbox launch failure. Lint could not run because the required Windows sandbox failed to launch: its request exceeded the environment-value length limit. No check produced a verdict."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:15.

A new check takes 48 s.

**Where it is**

Internal name: c-09b4a17a12.

Repository: Akashog123/fastify. Change: 09b4a17a12.

Checks use base: ae312eea4e.

Final commit: fa30717394.

Branch: ripcord/undo-09b4a17a12.

Trace id: trace_9f316b2c-3f8e-4d45-a048-fc5d747a7d66.

**The change**

Written by Lazizbek Ergashev, on main since 2026-09-25 15:34; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #195](<https://github.com/Akashog123/fastify/pull/195>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #6901 fix(types): custom logger instance not assignable to FastifyInstance</summary>

<a id="c-6ed472b6fe"></a>

It is identical to Git’s undo.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_19a8ba90aaef4d13; 7 tool calls; 1 refused; 47 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored \`Logger\` in exactly the three specified type arguments, preserving later work and leaving tests and documentation untouched. Only the two allowed files changed, with no conflict markers or commit. Verification was blocked because the shell sandbox could not start, so lint could not run. Lint could not run because the required Windows sandbox failed to start: its request exceeded the environment-value size limit. No build or test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:22.

A new check takes 39 s.

**Where it is**

Internal name: c-6ed472b6fe.

Repository: Akashog123/fastify. Change: 6ed472b6fe.

Checks use base: ae312eea4e.

Final commit: 567d26dc42.

Branch: ripcord/undo-6ed472b6fe.

Trace id: trace_9ac749e5-e6c6-4554-b291-08cdac1f0d4f.

**The change**

Written by Antonio Tripodi, on main since 2026-09-24 09:57; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #197](<https://github.com/Akashog123/fastify/pull/197>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #6963 types: restrict route lookup methods</summary>

<a id="c-dfd9dc0b9b"></a>

It is identical to Git’s undo.

No test is recorded as noticing this undo.

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_a7e472a041874bb6; 6 tool calls; 1 refused; 36 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored method to the RouteOptions Pick for hasRoute and findRoute, preserving their generics and return types. Only types/instance.d.ts changed; tests and other files remain untouched, and nothing was committed. Verification was blocked because the required shell sandbox could not start. ESLint could not run: the required Windows sandbox failed to start because its request exceeded the environment-value size limit. No verification verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:22.

A new check takes 37 s.

**Where it is**

Internal name: c-dfd9dc0b9b.

Repository: Akashog123/fastify. Change: dfd9dc0b9b.

Checks use base: ae312eea4e.

Final commit: 8e94b6bf1d.

Branch: ripcord/undo-dfd9dc0b9b.

Trace id: trace_77a2184a-cc05-40ac-b4c2-4996d4eb7fd8.

**The change**

Written by haoxiang Yan, on main since 2026-09-23 23:39; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #198](<https://github.com/Akashog123/fastify/pull/198>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #7039 perf: read the merged headers once in the trust proxy getters</summary>

<a id="c-4a3e325483"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 7039

Tests that notice this undo:

- test/internals/request.test.js: Request with trust proxy - host getter reads the merged headers once
- test/internals/request.test.js: Request with trust proxy - protocol getter reads the merged headers once

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 6 min.

Tirion: sess_29d6eb871ab36d67; 9 tool calls; 2 refused; 58 s; estimated $0.06.

> Tirion's words, not checked by us: "Removed only the host/protocol header snapshots and allocation comments in lib/request.js, preserving trust gating, socket safeguards, hostname behavior, and fallbacks. Only that file changed; no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup failure, so tests could not run. The request tests could not run because the required Windows sandbox failed to start: its environment exceeded the 32,766-character limit. Unsandboxed recovery was also denied by workspace policy."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 5.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:30.

A new check takes 56 s.

**Where it is**

Internal name: c-4a3e325483.

Repository: Akashog123/fastify. Change: 4a3e325483.

Checks use base: ae312eea4e.

Final commit: 1197ce9cfd.

Branch: ripcord/undo-4a3e325483.

Trace id: trace_bda88e38-bb43-412f-ad67-4ca5fd4ade7d.

**The change**

Written by Abdellatif Anaflous, on main since 2026-09-23 02:07; first released in v6.0.0-alpha.5.

Not recorded: inspector text.

[Pull request #199](<https://github.com/Akashog123/fastify/pull/199>)

</details>

</details>

<details class="card">
<summary>Do not undo: this change fixed a published flaw: d66ebd121c fix: reject malformed URLs before custom 404 handlers</summary>

<a id="c-d66ebd121c"></a>

Do not undo: this change fixed a published flaw.

Known flaw: GHSA-p68q-wchp-6fh7 (the commit does not say so; our crew matched it with the advisory)

Tests that notice this undo:

- test/404s.test.js: Bad URL does not invoke an encapsulated not found handler
- test/404s.test.js: customized 404
- test/404s.test.js: No route registered
- test/router-options.test.js: Should honor routerOptions.onBadUrl when no method tree exists

Git would write:

lib/four-oh-four.js:42: let \_routeEventHandler = null

lib/four-oh-four.js:66: function createRouteEventHandler () {

lib/four-oh-four.js:67: return function onRouteEvent (path, req, res) {

lib/four-oh-four.js:68: const fourOhFourContext = this\[kFourOhFourLevelInstance\]\[kFourOhFourContext\]

lib/four-oh-four.js:69: const id = getGenReqId(fourOhFourContext.server, req)

lib/four-oh-four.js:70: const childLogger = createChildLogger(fourOhFourContext, logger, req, id)

lib/four-oh-four.js:71: const request = new Request(id, null, req, null, childLogger, fourOhFourContext)

lib/four-oh-four.js:72: const reply = new Reply(res, request, childLogger)

lib/four-oh-four.js:73: 

lib/four-oh-four.js:74: \_routeEventHandler(request, reply)

lib/four-oh-four.js:75: }

lib/four-oh-four.js:76: }

lib/four-oh-four.js:77: 

lib/four-oh-four.js:133: handler = handler.bind(this)

lib/four-oh-four.js:134: // update route event handler

lib/four-oh-four.js:135: \_routeEventHandler = handler

lib/four-oh-four.js:137: handler = basic404

lib/four-oh-four.js:138: // update route event handler

This rollback has:

lib/four-oh-four.js:35: let \_routeEventHandler

lib/four-oh-four.js:121: \_routeEventHandler = handler = handler.bind(this)

#### Read these lines in lib/four-oh-four.js, new in this rollback:

<pre><code>35:   let &#95;routeEventHandler
121:       &#95;routeEventHandler = handler = handler.bind(this)
123:       &#95;routeEventHandler = handler = basic404
165:     return function (path, req, res) {
166:       const context = this&#91;kFourOhFourLevelInstance&#93;&#91;kFourOhFourContext&#93;
167:       const id = getGenReqId(context.server, req)
168:       const childLogger = createChildLogger(context, logger, req, id)
169:       const request = new Request(id, null, req, null, childLogger, context)
172:       context.server&#91;kLogController&#93;.incomingRequest(request, reply)
173:       return &#95;routeEventHandler(request, reply)</code></pre>

#### Not restored

lib/four-oh-four.js:41: let \_routeEventHandler = null

lib/four-oh-four.js:66: return function onRouteEvent (path, req, res) {

lib/four-oh-four.js:67: const fourOhFourContext = this\[kFourOhFourLevelInstance\]\[kFourOhFourContext\]

lib/four-oh-four.js:68: const id = getGenReqId(fourOhFourContext.server, req)

lib/four-oh-four.js:69: const childLogger = createChildLogger(fourOhFourContext, logger, req, id)

lib/four-oh-four.js:70: const request = new Request(id, null, req, null, childLogger, fourOhFourContext)

lib/four-oh-four.js:73: \_routeEventHandler(request, reply)

lib/four-oh-four.js:133: // update route event handler

lib/four-oh-four.js:134: \_routeEventHandler = handler

lib/four-oh-four.js:137: // update route event handler

lib/four-oh-four.js:138: \_routeEventHandler = basic404

#### Also removed

This undo also takes out 2 lines that are older than the change.

The inspector saw it and had no objection.

- lib/four-oh-four.js:118: handler = handler.bind(this)
- lib/four-oh-four.js:120: handler = basic404

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_e277feefcd454cec; 13 tool calls; 3 refused; 1 min; estimated $0.08.

> Tirion's words, not checked by us: "Restored the 404 router-event handlers in lib/four-oh-four.js while preserving the live context and unknown-method fallback; no other files changed or conflict markers remain. Sandbox startup failures blocked reading the original Git diff and running tests, so verification remains incomplete. The covering tests could not run: the Windows sandbox failed to start because an environment value exceeded its size limit, and elevated execution was denied."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Recounted: test/404s.test.js:1836, 400 became 404.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 26.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:28.

A new check takes 49 s.

**Where it is**

Internal name: c-d66ebd121c.

Repository: Akashog123/fastify. Change: d66ebd121c.

Checks use base: ae312eea4e.

Final commit: 4c5f8d8920.

Branch: ripcord/undo-d66ebd121c.

Trace id: trace_bf708ebf-fdb3-45b6-b750-1e42d95c0a74.

**The change**

Written by Matteo Collina, on main since 2026-09-04 03:02; first released in v6.0.0-alpha.3.

Not recorded: inspector text.

[Pull request #200](<https://github.com/Akashog123/fastify/pull/200>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: #6965 fix: callNotFound should run not-found preHandler regardless of registration order</summary>

<a id="c-4176096a31"></a>



Known flaw: GHSA-gm8r-x7h4-fm5r

Tests that notice this undo:

- test/404s.test.js: preHandler hook in setNotFoundHandler should be called when callNotFound and the route is registered first

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_48a665530b7adcfe; 10 tool calls; 2 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Restored the detached shallow copy in \`setContext\` and removed its prototype explanation, preserving both assignments and unknown-method fallback routing. Only \`lib/four-oh-four.js\` changed; no conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup error, so the tests could not run. The covering check, \`node --test "test/404s.test.js"\`, could not start because the Windows sandbox exceeded its environment-size limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Recounted: test/404s.test.js:1229, 11 became 10.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 2.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:34.

A new check takes 47 s.

**Where it is**

Internal name: c-4176096a31.

Repository: Akashog123/fastify. Change: 4176096a31.

Checks use base: ae312eea4e.

Final commit: 5fa32c1224.

Branch: ripcord/undo-4176096a31.

Trace id: trace_de532fe1-fd5d-47bc-9c7c-c18c3099705d.

**The change**

Written by Matteo Collina, on main since 2026-08-23 13:34; first released in v6.0.0-alpha.3.

Not recorded: inspector text.

[Pull request #201](<https://github.com/Akashog123/fastify/pull/201>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6719 Fix prefix route options url</summary>

<a id="c-6e95cb9f6d"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6719

Tests that notice this undo:

- test/route-prefix.test.js: reports the canonical route url for hidden prefix trailing slash route

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_9ec827452ace2245; 10 tool calls; 2 refused; 52 s; estimated $0.05.

> Tirion's words, not checked by us: "Removed only the configuration URL change in lib/route.js, restoring the computed url while preserving routing logic and leaving tests untouched. No conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup failure, so tests could not run. The covering test command could not start because the Windows sandbox exceeded its environment-value limit; policy also blocked unsandboxed execution. Test results remain unverified."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:36.

A new check takes 40 s.

**Where it is**

Internal name: c-6e95cb9f6d.

Repository: Akashog123/fastify. Change: 6e95cb9f6d.

Checks use base: ae312eea4e.

Final commit: 12ea468ae5.

Branch: ripcord/undo-6e95cb9f6d.

Trace id: trace_ede9330c-f9d9-461f-a4df-37e3afd5e708.

**The change**

Written by Paul Kagiri, on main since 2026-08-16 19:26; first released in v6.0.0-alpha.2.

Not recorded: inspector text.

[Pull request #202](<https://github.com/Akashog123/fastify/pull/202>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6940 fix: run preClose hook exactly once per declaring instance</summary>

<a id="c-f5ef34443c"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 6940

Tests that notice this undo:

- test/close.test.js: preClose runs exactly once with a child plugin
- test/close.test.js: preClose runs exactly once with nested child plugins

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_85d89316299b7f5a; 9 tool calls; 2 refused; 48 s; estimated $0.04.

> Tirion's words, not checked by us: "Removed only \`preClose\` from immediate hook registration, restoring its deferred path while preserving other handling. Only \`fastify.js\` changed; tests and documentation remain untouched, with no conflict markers or commit created. Verification was blocked by a Windows sandbox startup failure, so tests could not run. The close tests could not run because the required Windows sandbox failed to start: its request exceeded the environment-value size limit. Escalated execution was also blocked by workspace policy."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:39.

A new check takes 34 s.

**Where it is**

Internal name: c-f5ef34443c.

Repository: Akashog123/fastify. Change: f5ef34443c.

Checks use base: ae312eea4e.

Final commit: 7da56626c3.

Branch: ripcord/undo-f5ef34443c.

Trace id: trace_313f8e68-8d9e-4fda-93c6-68e1a32480d3.

**The change**

Written by Jawad Ali, on main since 2026-08-14 14:50; first released in v6.0.0-alpha.2.

Not recorded: inspector text.

[Pull request #203](<https://github.com/Akashog123/fastify/pull/203>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6860 fix: remove raw response headers</summary>

<a id="c-e4ffc20532"></a>

2 tests notice it, the other 2,522 give the same result as today.

npx ripcord undo 6860

Tests that notice this undo:

- test/internals/reply.test.js: reply.removeHeader removes layered headers
- test/internals/reply.test.js: reply.removeHeader removes raw headers

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_82806e75cfdd2764; 10 tool calls; 2 refused; 54 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored the original header deletion in lib/reply.js, removing raw-header removal while preserving the comment, chaining, and unrelated code. Only that file changed; no conflict markers remain, and nothing was committed. Verification was blocked because the required shell sandbox could not start, so tests could not run. The reply tests could not run because the required Windows sandbox failed to start: its environment payload exceeded the size limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2518 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:41.

A new check takes 40 s.

**Where it is**

Internal name: c-e4ffc20532.

Repository: Akashog123/fastify. Change: e4ffc20532.

Checks use base: ae312eea4e.

Final commit: 46ac72689a.

Branch: ripcord/undo-e4ffc20532.

Trace id: trace_39d4cc77-f95a-40ad-b910-d7684fc4aa84.

**The change**

Written by Ram, on main since 2026-08-12 16:02; first released in v6.0.0-alpha.1.

Not recorded: inspector text.

[Pull request #204](<https://github.com/Akashog123/fastify/pull/204>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6846 fix: reset lastIndex before testing global/sticky content-type RegExp parsers</summary>

<a id="c-16a74e7cb2"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6846

Tests that notice this undo:

- test/content-parser.test.js: content-type match - RegExp with global flag

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_f18baea2cfef1c0d; 8 tool calls; 2 refused; 53 s; estimated $0.05.

> Tirion's words, not checked by us: "Removed only the explanatory comment and lastIndex reset from lib/content-type-parser.js, preserving lookup, caching, fallback, and body-reader behavior; no tests were changed or commit made. No conflict markers remain, but verification was blocked because the Windows sandbox could not start. The parser tests could not run: the required Windows sandbox failed to launch because an environment value exceeded its size limit, and policy blocked unsandboxed execution."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:44.

A new check takes 42 s.

**Where it is**

Internal name: c-16a74e7cb2.

Repository: Akashog123/fastify. Change: 16a74e7cb2.

Checks use base: ae312eea4e.

Final commit: 531dcd6933.

Branch: ripcord/undo-16a74e7cb2.

Trace id: trace_3eb4505d-9f2e-4f66-9f0f-61103dc7e5ad.

**The change**

Written by Zane Wang, on main since 2026-08-08 12:07; first released in v5.11.3.

Not recorded: inspector text.

[Pull request #205](<https://github.com/Akashog123/fastify/pull/205>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6892 fix: recognize constructor-assigned built-in properties as decorator dependencies</summary>

<a id="c-27938ac777"></a>

4 tests notice it, the other 2,520 give the same result as today.

npx ripcord undo 6892

Tests that notice this undo:

- test/decorator-instance-properties.test.js: decorateReply accepts built-in reply properties as dependencies
- test/decorator-instance-properties.test.js: decorateRequest accepts built-in properties as dependencies inside a plugin
- test/decorator-instance-properties.test.js: decorateRequest accepts built-in properties mixed with user decorators as dependencies
- test/decorator-instance-properties.test.js: decorateRequest accepts built-in request properties as dependencies

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_0d979c8ffaac1a2f; 7 tool calls; 1 refused; 40 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored checkExistence-only dependency validation in lib/decorate.js, preserving hasInstanceProperty and all other callers; no tests changed or commit made. Only that one line changed, but sandbox startup failures blocked reading the original commit and running tests. Test verification remains blocked: the required Windows sandbox cannot start because its request exceeds the environment-value size limit, so the test command never ran."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2516 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:46.

A new check takes 47 s.

**Where it is**

Internal name: c-27938ac777.

Repository: Akashog123/fastify. Change: 27938ac777.

Checks use base: ae312eea4e.

Final commit: 401d7c0ef9.

Branch: ripcord/undo-27938ac777.

Trace id: trace_57493864-b1e0-4997-a53c-d5056d1003ae.

**The change**

Written by aqu, on main since 2026-08-08 12:06; first released in v5.11.3.

Not recorded: inspector text.

[Pull request #206](<https://github.com/Akashog123/fastify/pull/206>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6910 refactor!: remove Promise.withResolvers ponyfill</summary>

<a id="c-e5df35542e"></a>

The required checks did not all pass.

No test is recorded as noticing this undo.

Git would write:

fastify.js:60: const PonyPromise = require('./lib/promise')

lib/promise.js:6: let res, rej

lib/promise.js:7: const promise = new Promise((resolve, reject) => {

lib/promise.js:8: res = resolve

lib/promise.js:9: rej = reject

lib/promise.js:11: return { promise, resolve: res, reject: rej }

lib/promise.js:15: // TODO(20.x): remove when node@20 is not supported

lib/promise.js:17: ? Promise.withResolvers.bind(Promise) // Promise.withResolvers must bind to itself

lib/promise.js:18: /\* c8 ignore next \*/

lib/promise.js:19: : withResolvers, // Tested using the kTestInternals

lib/promise.js:20: \[kTestInternals\]: {

lib/promise.js:21: withResolvers

lib/promise.js:22: }

This rollback has:

fastify.js:41: const PonyPromise = require('./lib/promise')

lib/promise.js:6: let resolve

lib/promise.js:7: let reject

lib/promise.js:8: const promise = new Promise((\_resolve, \_reject) => {

lib/promise.js:9: resolve = \_resolve

lib/promise.js:10: reject = \_reject

lib/promise.js:12: return { promise, resolve, reject }

#### Read these lines in lib/promise.js, new in this rollback:

<pre><code>6:   let resolve
7:   let reject
8:   const promise = new Promise((&#95;resolve, &#95;reject) =&gt; {
9:     resolve = &#95;resolve
10:     reject = &#95;reject
12:   return { promise, resolve, reject }
17:     ? Promise.withResolvers.bind(Promise)
18:     : withResolvers
20: module.exports&#91;kTestInternals&#93; = { withResolvers }</code></pre>

#### Not restored

lib/promise.js:6: let res, rej

lib/promise.js:7: const promise = new Promise((resolve, reject) => {

lib/promise.js:8: res = resolve

lib/promise.js:9: rej = reject

lib/promise.js:11: return { promise, resolve: res, reject: rej }

lib/promise.js:15: // TODO(20.x): remove when node@20 is not supported

lib/promise.js:17: ? Promise.withResolvers.bind(Promise) // Promise.withResolvers must bind to itself

lib/promise.js:18: /\* c8 ignore next \*/

lib/promise.js:19: : withResolvers, // Tested using the kTestInternals

lib/promise.js:20: \[kTestInternals\]: {

lib/promise.js:21: withResolvers

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 3 min: Failed checks: lint.

Attempt 2 passed all checks in 11 min.

Tirion: sess_b9d61905a1ac1bb0, sess_a8aa1a87b52d41ff; 27 tool calls; 7 refused; 3 min; estimated $0.19.

> Tirion's words, not checked by us: "Restored PonyPromise calls and the bound-native/fallback ponyfill with its test-internals export, changing only the three allowed files and leaving tests untouched. The main difficulty was a sandbox startup failure that blocked Git inspection, lint, and test execution; no conflict markers remain, and nothing was committed. Lint and regression tests could not start because the required Windows sandbox exceeded its environment-value size limit. Verification remains blocked."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2529 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 90.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:59.

A new check takes 34 s.

**Where it is**

Internal name: c-e5df35542e.

Repository: Akashog123/fastify. Change: e5df35542e.

Checks use base: ae312eea4e.

Final commit: 334ad82623.

Branch: ripcord/undo-e5df35542e.

Trace id: trace_0c9464c8-a657-4e11-8b78-2263459b9f8d.

**The change**

Written by Jean Michelet, on main since 2026-08-06 22:08; first released in v6.0.0-alpha.0.

Not recorded: inspector text.

[Pull request #208](<https://github.com/Akashog123/fastify/pull/208>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6889 fix: do not force close in-flight connections on 'idle'</summary>

<a id="c-9ba6d6016f"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 6889

Tests that notice this undo:

- test/close.test.js: does not destroy connections with in-flight requests (default options)
- test/close.test.js: does not destroy connections with in-flight requests (forceCloseConnections - idle)

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 11 min.

Tirion: sess_3c1ef42f8a76fba1; 8 tool calls; 1 refused; 45 s; estimated $0.03.

> Tirion's words, not checked by us: "Restored only the truthy condition in fastify.js, preserving surrounding shutdown behavior; tests and documentation remain untouched. No commit was made. Verification was blocked because the required shell sandbox could not start. The shutdown test command could not run: the required Windows sandbox failed to start because its environment exceeded the size limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:59.

A new check takes 35 s.

**Where it is**

Internal name: c-9ba6d6016f.

Repository: Akashog123/fastify. Change: 9ba6d6016f.

Checks use base: ae312eea4e.

Final commit: d1d1ce1b1b.

Branch: ripcord/undo-9ba6d6016f.

Trace id: trace_0ebea776-168e-4e42-bf3f-17469de715a8.

**The change**

Written by aqu, on main since 2026-08-03 13:23; first released in v5.11.1.

Not recorded: inspector text.

[Pull request #207](<https://github.com/Akashog123/fastify/pull/207>)

</details>

</details>

<details class="card">
<summary>Rollback, but no test shows a difference: #6888 fix(types): allow explicit http2: false in server options</summary>

<a id="c-0f54a40f63"></a>

It is identical to Git’s undo.

No test is recorded as noticing this undo.

Also lost: 2 lines from 1d1cf69d0a refactor(types)!: remove deprecated FastifyPlugin type (#6897).

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_a824b5bc9b01882c; 8 tool calls; 1 refused; 40 s; estimated $0.05.

> Tirion's words, not checked by us: "Removed both \`http2?: false\` properties from \`fastify.d.ts\`, preserving unrelated declarations and leaving tests and documentation untouched. Only the two intended lines changed, with no conflict markers; verification was limited because the sandbox could not start Git inspection or lint. No commit was made. Lint could not run because the required Windows sandbox failed to start: its environment payload exceeded the 32,766-character limit. No build or test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2521 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:59.

A new check takes 40 s.

**Where it is**

Internal name: c-0f54a40f63.

Repository: Akashog123/fastify. Change: 0f54a40f63.

Checks use base: ae312eea4e.

Final commit: a8608a7a4f.

Branch: ripcord/undo-0f54a40f63.

Trace id: trace_2a91e90e-cfbe-45e9-af3f-fe459be8be14.

**The change**

Written by Antonio Tripodi, on main since 2026-08-02 16:31; first released in v5.11.1.

Not recorded: inspector text.

[Pull request #209](<https://github.com/Akashog123/fastify/pull/209>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6483 fix(validation): correctly update falsy values from validator</summary>

<a id="c-325682c9e5"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6483

Tests that notice this undo:

- test/fix-6411.test.js: custom validatorCompiler returning falsy values should update request param

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_927d6634f5c196ab; 6 tool calls; 0 refused; 45 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored only the \`ret && ret.value\` truthiness check in \`lib/validation.js\`, preserving surrounding later work; no tests were changed and no commit was made. Verification was blocked because the required Windows sandbox could not start, so the original-change inspection and regression test could not run. The regression test could not run: the required Windows sandbox failed to start because its request exceeded the environment-value size limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 13:59.

A new check takes 34 s.

**Where it is**

Internal name: c-325682c9e5.

Repository: Akashog123/fastify. Change: 325682c9e5.

Checks use base: ae312eea4e.

Final commit: 2de07b46f0.

Branch: ripcord/undo-325682c9e5.

Trace id: trace_dba71153-6b5c-4303-a092-778413e230ec.

**The change**

Written by Zexu Jin, on main since 2026-07-26 18:29; first released in v5.11.0.

Not recorded: inspector text.

[Pull request #210](<https://github.com/Akashog123/fastify/pull/210>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6838 fix: normalize method in findRoute</summary>

<a id="c-6682c4f9a7"></a>

1 test notices it, the other 2,523 give the same result as today.

npx ripcord undo 6838

Tests that notice this undo:

- test/find-route.test.js: findRoute should find a route even if method is not uppercased

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_4981af0d5d155fac; 8 tool calls; 2 refused; 57 s; estimated $0.05.

> Tirion's words, not checked by us: "Restored direct options.method forwarding in lib/route.js, preserving hasRoute normalization and all other behavior; only that file changed, and tests remain untouched. Verification was blocked by a sandbox startup error, so the commit inspection and test run could not execute. No commit was made. The covering test command, node --test "test/find-route.test.js", could not start because the required Windows sandbox rejected an oversized environment value. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:05.

A new check takes 35 s.

**Where it is**

Internal name: c-6682c4f9a7.

Repository: Akashog123/fastify. Change: 6682c4f9a7.

Checks use base: ae312eea4e.

Final commit: 6f74b5f757.

Branch: ripcord/undo-6682c4f9a7.

Trace id: trace_88b5e1b7-780c-4bb5-b807-a7b1207f4d00.

**The change**

Written by Ram, on main since 2026-07-11 19:45; first released in v5.11.0.

Not recorded: inspector text.

[Pull request #212](<https://github.com/Akashog123/fastify/pull/212>)

</details>

</details>

<details class="card">
<summary>We could not do it: #6810 fix: clear socket.\_meta on reply.hijack() when onTimeout is registered</summary>

<a id="c-7f6d319806"></a>

The required checks did not all pass.

No test is recorded as noticing this undo.

Git would write:

lib/route.js:639: 

lib/route.js:640: if (context.onTimeout !== null) {

lib/route.js:641: if (!request.raw.socket.\_meta) {

lib/route.js:642: request.raw.socket.on('timeout', handleTimeout)

lib/route.js:643: }

lib/route.js:644: request.raw.socket.\_meta = { context, request, reply }

lib/route.js:645: }

This rollback has:

lib/route.js:627: if (context.onTimeout !== null) {

lib/route.js:628: if (!request.raw.socket.\_meta) {

lib/route.js:629: request.raw.socket.on('timeout', handleTimeout)

lib/route.js:630: }

lib/route.js:631: request.raw.socket.\_meta = { context, request, reply }

lib/route.js:632: }

lib/route.js:633: 

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_c05937a3954b1053; 9 tool calls; 2 refused; 1 min; estimated $0.05.

> Tirion's words, not checked by us: "Reverted the targeted socket cleanup and restored timeout setup after dispatch, preserving independent lifecycle behavior. Only the two allowed files changed; tests stayed untouched, no conflict markers remain, and nothing was committed. Verification was blocked because the sandbox could not start. The hook tests could not run: the required Windows sandbox failed to start because its environment exceeded the size limit, and policy blocked running outside it. No test verdict is available."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 7.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:05.

A new check takes 37 s.

**Where it is**

Internal name: c-7f6d319806.

Repository: Akashog123/fastify. Change: 7f6d319806.

Checks use base: ae312eea4e.

Final commit: 268f910e52.

Branch: ripcord/undo-7f6d319806.

Trace id: trace_d2651d27-678c-42de-9142-cd805abbcfde.

**The change**

Written by Akshat Mehta, on main since 2026-07-01 14:36; first released in v5.10.0.

Not recorded: inspector text.

[Pull request #211](<https://github.com/Akashog123/fastify/pull/211>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6803 fix: avoid double slash when joining nested prefixes</summary>

<a id="c-2f597a9297"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6803

Tests that notice this undo:

- test/route-prefix.test.js: Prefix with trailing / and nested prefix without leading /

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_ed3fb422fe239fe6; 6 tool calls; 1 refused; 45 s; estimated $0.07.

> Tirion's words, not checked by us: "Restored the original prefix condition and removed its added comment in \`lib/plugin-override.js\`, preserving the other logic and leaving tests untouched. Only that file changed; no commit was made. Verification was blocked because the Windows sandbox could not start. The prefix test command could not run: the required Windows sandbox failed to start because its environment exceeded the 32,766-character limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:10.

A new check takes 46 s.

**Where it is**

Internal name: c-2f597a9297.

Repository: Akashog123/fastify. Change: 2f597a9297.

Checks use base: ae312eea4e.

Final commit: d7f34048a1.

Branch: ripcord/undo-2f597a9297.

Trace id: trace_1b2ef85a-6dda-4d46-8e0b-f9b5d6a42c46.

**The change**

Written by RohithV, on main since 2026-06-21 18:24; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #213](<https://github.com/Akashog123/fastify/pull/213>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6714 fix: ignore duplicate trailer completions</summary>

<a id="c-9026164f5a"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6714

Tests that notice this undo:

- test/reply-trailers.test.js: mixed callback and promise trailers only use the first completion

Git would write:

lib/reply.js:1018: // TODO: we may protect multiple callback calls

lib/reply.js:1019: //       or mixing async-await with callback

This rollback has: nothing.

#### Not restored

lib/reply.js:852: // TODO: we may protect multiple callback calls

lib/reply.js:853: //       or mixing async-await with callback

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 failed at the full suite after 3 min: broke 3 tests of #6953, "send trailers when payload is stream".

Attempt 2 passed all checks in 4 min.

Tirion: sess_3daf60a45148365d, sess_bc404282e7d5f307; 28 tool calls; 8 refused; 3 min; estimated $0.16.

> Tirion's words, not checked by us: "Removed all three guard lines only from \`lib/reply.js\`, preserving later stream handling; no conflict markers remain, and nothing was committed. Sandbox startup failures blocked Git and tests, so I could not recover the original TODO comments or verify execution. The trailer tests could not run: the required Windows sandbox failed to start because its environment exceeded Windows’ size limit. Execution remains unverified."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 0.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:14.

A new check takes 51 s.

**Where it is**

Internal name: c-9026164f5a.

Repository: Akashog123/fastify. Change: 9026164f5a.

Checks use base: ae312eea4e.

Final commit: 4f2e62da95.

Branch: ripcord/undo-9026164f5a.

Trace id: trace_7a8f415e-875f-42ec-b561-7fab287bde17.

**The change**

Written by Matteo Collina, on main since 2026-05-07 14:17; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #214](<https://github.com/Akashog123/fastify/pull/214>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6657 fix: correct isCustomSerializerCompiler flag check</summary>

<a id="c-d76dbcd58b"></a>

2 tests notice it, the other 2,523 give the same result as today.

npx ripcord undo 6657

Tests that notice this undo:

- test/internals/schema-controller-perf.test.js: isCustomSerializerCompiler flag is set correctly when only buildSerializer is provided
- test/internals/schema-controller-perf.test.js: isCustomValidatorCompiler flag is set correctly when only buildValidator is provided

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_658dc54c61ead616; 8 tool calls; 2 refused; 54 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored the flag check to \`buildValidator\`, changing only \`lib/schema-controller.js\` and preserving surrounding behavior and tests. Nothing was committed. Verification was blocked by a Windows sandbox startup failure, so tests could not run. The test command could not start because the Windows sandbox exceeded its environment-size limit; policy also blocked running outside that sandbox. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:15.

A new check takes 47 s.

**Where it is**

Internal name: c-d76dbcd58b.

Repository: Akashog123/fastify. Change: d76dbcd58b.

Checks use base: ae312eea4e.

Final commit: 8a4336f22a.

Branch: ripcord/undo-d76dbcd58b.

Trace id: trace_f283f334-4014-4574-a05d-ada7602a543a.

**The change**

Written by Ran, on main since 2026-04-20 23:07; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #215](<https://github.com/Akashog123/fastify/pull/215>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6678 fix: error.code not present on some routing errors (#6674)</summary>

<a id="c-d9659819fb"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6678

Tests that notice this undo:

- test/throw.test.js: Fastify should throw on multiple assignment to the same route with array method

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 3 min.

Tirion: sess_98500b236fa6c0b6; 11 tool calls; 4 refused; 59 s; estimated $0.04.

> Tirion's words, not checked by us: "Restored the single duplicate-route message check using \`opts.method\`, changing only \`lib/route.js\` and preserving surrounding behavior. No conflict markers remain, and nothing was committed. Verification was blocked because the sandbox could not start the test command. The test command could not run: the Windows sandbox failed to start because its environment exceeded the size limit, and policy blocked unsandboxed execution. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:19.

A new check takes 44 s.

**Where it is**

Internal name: c-d9659819fb.

Repository: Akashog123/fastify. Change: d9659819fb.

Checks use base: ae312eea4e.

Final commit: 04b8e7a539.

Branch: ripcord/undo-d9659819fb.

Trace id: trace_5b5d101c-edd6-4457-ac8e-d35ee05e4482.

**The change**

Written by Matteo Collina, on main since 2026-04-19 23:25; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #216](<https://github.com/Akashog123/fastify/pull/216>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6669 fix: avoid duplicate closeIdleConnections call on native servers</summary>

<a id="c-c2ba18c177"></a>

1 test notices it, the other 2,523 give the same result as today.

npx ripcord undo 6669

Tests that notice this undo:

- test/custom-http-server.test.js: Should not make an extra closeIdleConnections call for native servers

Git would write:

fastify.js:425: // Not needed in Node 19

This rollback has:

fastify.js:424: // Node.js 19 will close idle connections by default

#### Read these lines in fastify.js, new in this rollback:

<pre><code>424:           // Node.js 19 will close idle connections by default</code></pre>

#### Not restored

fastify.js:385: // Not needed in Node 19

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 4 min.

Tirion: sess_357d1c206ec8edea; 14 tool calls; 4 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Changed only fastify.js to explicitly close idle connections for native servers and added the Node 19 comment, preserving later shutdown logic and all tests. No conflict markers remain, and nothing was committed. Sandbox startup failures blocked tests and verification of the comment’s exact original wording. The targeted test could not run because the Windows sandbox failed to start: its environment value exceeded the 32,766-character limit. No test verdict is available."

**What was checked**

Control: differs from Git's reverse patch. Compare Git would write with This rollback has.

Suite: 2519 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 4.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:21.

A new check takes 53 s.

**Where it is**

Internal name: c-c2ba18c177.

Repository: Akashog123/fastify. Change: c2ba18c177.

Checks use base: ae312eea4e.

Final commit: 7a206de7d4.

Branch: ripcord/undo-c2ba18c177.

Trace id: trace_9be9b9da-ba20-4d62-b9e9-3a45f8341f15.

**The change**

Written by Trivikram Kamat, on main since 2026-04-19 18:28; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #217](<https://github.com/Akashog123/fastify/pull/217>)

</details>

</details>

<details class="card">
<summary>Tested rollback: #6676 fix: prevent duplicate res.end in sendTrailer with sync callbacks</summary>

<a id="c-d33f017ffe"></a>

1 test notices it, the other 2,524 give the same result as today.

npx ripcord undo 6676

Tests that notice this undo:

- test/reply-trailers.test.js: send is called once when multiple trailer callbacks run synchronously

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_e0dcb7a361a3e9db; 13 tool calls; 2 refused; 55 s; estimated $0.06.

> Tirion's words, not checked by us: "Removed the sent guard and restored \`handled === 0\` in lib/reply.js, preserving later stream handling and leaving tests untouched. Only the allowed file changed, no conflict markers remain, and nothing was committed. Verification was blocked because the required sandbox could not start, so the trailer tests did not run. The trailer test command could not run: the required Windows sandbox failed to start because its request exceeded an environment-value size limit. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 1.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:27.

A new check takes 1 min.

**Where it is**

Internal name: c-d33f017ffe.

Repository: Akashog123/fastify. Change: d33f017ffe.

Checks use base: ae312eea4e.

Final commit: 30e1ca3f1e.

Branch: ripcord/undo-d33f017ffe.

Trace id: trace_af5720b6-9e67-4116-b9f4-db4c1b4f28bf.

**The change**

Written by KaKa, on main since 2026-04-19 13:21; first released in v5.9.0.

Not recorded: inspector text.

[Pull request #218](<https://github.com/Akashog123/fastify/pull/218>)

</details>

</details>

<details class="card">
<summary>Do not undo: a known flaw comes back: 67f6c9b32c Merge commit from fork</summary>

<a id="c-67f6c9b32c"></a>



Known flaw: the one this security fix closed (GitHub merged it from a private advisory fork)

Tests that notice this undo:

- test/content-type.test.js: indicates media type is not correct format
- test/content-type.test.js: subtype with multiple fields validates as incorrect

<details class="technical"><summary>Technical details</summary>

**How it was made**

Attempt 1 passed all checks in 5 min.

Tirion: sess_17083dd64b9e923b; 9 tool calls; 2 refused; 1 min; estimated $0.06.

> Tirion's words, not checked by us: "Restored subtype prefix matching and reverted both comment additions only in lib/content-type.js, preserving later parsing and cache work. No conflict markers remain, and nothing was committed. Verification was blocked by a Windows sandbox startup error, so the tests could not run. The covering test command could not start because the required Windows sandbox exceeded its environment-size limit; the workspace hook also blocks unsandboxed execution. No test verdict is available."

**What was checked**

Control: identical to Git's exact reverse patch.

Suite: 2520 tests passed; 0 failed; 0 known red; 6 skipped.

Trace: 0 lines of the original source change left.

SonarQube: OK.

New lines judged: 3.

Inspector: no objection.

Git: clean.

Tested at 2026-12-23 14:29.

A new check takes 1 min.

**Where it is**

Internal name: c-67f6c9b32c.

Repository: Akashog123/fastify. Change: 67f6c9b32c.

Checks use base: ae312eea4e.

Final commit: 27cb6ca750.

Branch: ripcord/undo-67f6c9b32c.

Trace id: trace_30a934c3-e627-4c3a-8817-c3fd0a11c2bb.

**The change**

Written by James Sumners, on main since 2026-03-05 15:24; first released in v5.8.1.

Not recorded: inspector text.

[Pull request #219](<https://github.com/Akashog123/fastify/pull/219>)

</details>

</details>

<details class="waiting-cards"><summary>5 changes without a result</summary>

- <a id="c-1e0be1294e"></a>#6528 fix: remove format placeholder from FST_ERR_CTP_INVALID_MEDIA_TYPE message: Not checked: the night ended before its turn.
- <a id="c-89ec1068e1"></a>#7273 feat!: move the ajv option to schemaController.validatorOptions: Not checked: this undo changes installed packages.
- <a id="c-fcba984c0a"></a>#7096 feat: add routerOptions.compile to use find-my-way compiler mode: Not checked: this undo changes installed packages.
- <a id="c-1c49974805"></a>#6716 feat: add support of onMaxParamLength: Not checked: this undo changes installed packages.
- <a id="c-1d5f8ae199"></a>#6437 fix: ajv options type validation: Not checked: this undo changes installed packages.

</details>

## How to check this report

1. npx ripcord show 7095

2. git diff ae312eea4e7132ca9fe551a36a0b0f4a11991411 5544aad9d9a7f962cf60e09447edfb6be38ac253

3. Log: runs/night-shift.log (shift e907b2d0-575d-4aeb-a14e-4ceb73268725). Open the shift journal and the trace named on the card.

4. <code>npx ripcord undo 7095</code> This checks everything again and asks before it merges.

External effects, data migrations and published events are outside these checks. Installed package changes are not attempted; this report checks no file existence and merges nothing.

Versions: Ripcord 0.1.0 (5dda3a0714c3a06b18fa57ab932b4a3928529f97); Node 24.12.0; @future-agi/omega-core 1.0.1; @future-agi/omega-sdk 1.0.1; @future-agi/omega-memory 1.0.1; @future-agi/omega-studio-protocol 1.0.1.

Started 2026-12-23 07:30.

Ended 2026-12-23 14:30.

Report written at: 2026-12-23T14:32:17+05:30.

Trace id: trace_9f0908c4-3cf9-4481-be13-ca1256d79262; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_30ae3cb5-d15e-46dd-96b5-5303373d0693; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_db34a2e1-5090-4870-b2e7-d9991e750483; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_77c5ca5b-53a1-4fec-b80a-438933cf8992; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_19cb082b-99d5-46c7-b516-ae6d0edf9420; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_94168412-cad1-4089-81dc-47f66553c9a6; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_efa3f814-e4d0-4dc2-a6b8-d431a5f82004; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_bcdaf09a-4771-4e3d-819f-bd9cf7f52827; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6103f6c9-662b-4082-a0f2-f28fdb26e808; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_31703c6b-0e2c-46f8-98b1-c9007d8073df; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_1c775bee-1dbf-4110-9bef-141f43998244; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6b058d0d-3721-47ca-8ca1-8ecaab13fde0; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_88d2733e-b7a5-4519-8e0b-c22c436acdd1; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_26988179-826b-42f7-a2ef-a1592745aa7e; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_44adc310-c723-40e1-9674-bf4f41c46fa5; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_edab1109-7755-4103-bfc1-a0554350e5d4; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_414a6b24-b6db-4fbc-ba85-c31618dc1f29; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e3f87c48-edda-4180-b507-d5ac7f3ca1ac; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_76b0bcc2-2ee2-4f28-944a-7864da81caa4; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2f12ffcc-1c90-4cfe-a93c-cdfed206f521; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_79c73d48-c282-49c8-9a87-e0bb8ac097a2; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f6a0bdb4-275c-45e1-82e0-94677146724e; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2db2c289-7389-438a-a0d3-66cb16d22114; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_836999c3-d79a-4348-adcb-69bb316f2263; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_fa195b4c-ee5c-4710-ae2f-4f06d3fe9845; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_73a7e5a7-c50a-44ba-b011-d4a68be2b07f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_bff460a8-249e-4930-8bfa-bd449cbdef54; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_44dc54c3-f74a-4986-89c7-d0da3b21729b; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_87f61130-58c3-4842-abfb-1ec3922f38be; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3e69f45c-f32b-4c87-b925-64670e221804; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6e47cf0c-c470-4e5b-b3f5-46f1f819c540; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_63041564-eceb-4a26-a0b2-96798473010f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_be433edc-8285-4cd7-9dcf-bc5da3b49586; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6908f1df-e5dd-44eb-9db1-6cc5a4792dc0; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e1bc5c45-3eb3-4b7f-85e9-5999356ed4b6; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_b87e8847-0ca4-45df-b501-3ddc423de831; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_1ea39c49-3ece-4c4e-a2e3-b7b264f88ca5; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6b3f4509-ecf0-4c65-8da4-cd0f68bf6322; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_54ad705d-5650-49ad-83e5-9c14f777387a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_ff32b469-d2d8-4954-ab67-b0e35214c240; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9ab2eccb-701e-4bc7-b0fb-eee5dc20dc9c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_db4fa6fc-f08f-43d7-8cd1-8718b52d53d1; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3f9013cb-cf01-4f0e-bee7-80b95a52ebad; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c27404ed-1659-441c-997d-a02bc7394c96; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c80db6f1-3107-44bf-bca6-4c2ecab87426; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_44f0c861-b002-45e9-b867-47ba4a153cd9; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_8292dd16-8da7-404c-b79f-1d50bf4f8e5e; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d02f81d0-de74-473a-9023-51240a917d9f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0a3e9843-7a48-4ce5-9661-a5a503f761db; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_60a920c6-3adf-4928-964a-7f3a86285840; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_b5e7b4a7-5304-4f3e-8b72-04a69cbb22c4; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0fb72e0e-bfe1-4ad0-a1f0-6514d75f9c12; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_41a32b29-11b4-4480-b007-8ab826229657; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0c78cfb3-2637-45af-bdf5-af16dbf2b07a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9e73930a-a688-4117-8a35-1ce56e89f857; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_8649d5b7-073b-467e-a668-79fab28916f4; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_a6e147ad-cc7c-4a0f-8152-d56ba94c1f52; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_507d9493-3e74-425a-bd8c-bd4c6b28a0fd; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_a5f736d9-5bdf-4ec9-b0eb-ff1b2822da61; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_7be68ecc-3749-4d9c-8e70-c01fd1cadc2f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_32f40d65-3e16-4759-bbef-e0491e0f45df; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e01ca5ab-15a9-41d0-abcd-cb4bdef3931a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_bfbc9bbd-ede3-4645-8f8d-fe9dec384405; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9e49860e-7f46-47c2-8f6c-38fb68bc835d; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_7c2feeb5-afcd-4494-b843-d50a39d4f8b3; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e3efdfb8-db5b-4bab-983c-54d0873aae41; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9a4e91f5-38ea-446c-96e3-e6fd10854998; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_888fd608-03e4-4def-bc18-0dab97430580; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3a484abd-d021-482e-b1ef-2ba4afb1cd8f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c7655110-04be-4948-bacd-3d0775e2fa02; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_178fa37a-d37b-41d3-be49-b5948e5c196d; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_42988110-079c-4630-98ce-b944ff784880; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_a59f5697-24c3-4ea3-bafc-9b5be1b7a1fb; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_a58c1082-33bb-45d2-ac65-c111c7c5ba07; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_73e11f0a-3af8-4d6d-96b9-8ff52b8364a5; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_360fc61e-49f3-48ec-9cc6-ee42049de6df; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_82beb074-a4a0-4235-8cac-1e404cab1f3f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f1a7d2dd-4a3f-4a14-b343-d0e70fd02b22; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d590dfff-4ee2-4316-80cd-55eb6f83914b; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_dc8ec0dd-7921-443a-86dc-370ec704a0c7; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_5dad333d-b9f8-4b53-898e-2bcbefa0c552; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0da5b183-514d-489d-b04a-0f4ac51f3d29; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_242dde16-ab6d-4fa4-983d-ca82d387c00c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_753ce33d-39b5-4a33-af63-950964cd37ad; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_8f9c6e1a-51cb-40e5-918c-7394157199c7; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_952c2429-fc04-4566-a063-c8f1bb7411c3; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_51b39031-b9b6-4f7b-8b3e-ac64a66c53a6; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_da6ceb3b-4ae6-4927-b5e8-a1d33a818b23; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_38aa74be-ee60-4d24-b8a4-2cb03afd146c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_efe0050e-d820-4e92-9d58-3c22a1250aff; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_caeabc88-9206-48ae-8567-7fa5b6c8c211; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c357f165-2e2b-442e-a463-e8d77f72ae7b; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_61ec30b3-b74b-4335-bd64-03949f186db4; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_24390d60-6332-460e-bad6-f90a0896fc07; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d132d198-096a-4ca9-9383-0ec7d3e8f356; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_de63c1be-5c54-4277-b106-e865cc0d37c7; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3d6a5ee1-91f4-4e5a-a243-6ad6839cee46; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_cb3fe0f0-e0ac-45da-8386-5d7d94fb863a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_bf4bfd54-42f0-43f9-bd07-a06c55d7ca13; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_b9d00cb2-d0c4-4770-aad6-3d8ee8f9f972; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_92f5bea8-88f5-4881-a66b-7869d5cd2367; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_629cf4a3-d313-4062-8750-b5e7f671bcc0; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_586e8e66-be40-4f8f-afaf-4cfdceae6a6e; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f73eb936-d9f5-426f-84c5-95427e071f52; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e13f83b0-277b-46d7-ad23-7e5b7a9ec056; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6573e23e-da04-4513-827b-1e2765972924; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_22ad26eb-d6fe-459c-a33b-2d1164081623; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f0d46cbf-1e82-4060-b395-5f028afcdb78; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_1a862bfe-b525-4105-8ed2-20b731c1f5d9; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2eb74b3a-c14a-498b-b3b3-3cb1e8d3b8db; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c8ffcbc6-ba88-4efd-8aa1-82c5948d4bf2; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_096394a7-64a9-41f7-b077-e7b28c7aa695; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_07823452-3d7a-4d08-b5ac-4fc669eba0cb; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4815714d-ccb6-4caa-8344-eb187236599c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_8557f9b8-3e91-4e94-bd86-da3657b46669; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_a7b6b895-66a9-4edd-853a-f24a6c471277; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_27dd4626-a071-41da-9a6b-64ac198918cf; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9ac27027-ff30-4f48-a02b-795c7316c9cf; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9ecb6380-a1e3-4d40-a115-5b19d27b50a9; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_a652ace2-be23-47cf-89f3-57c1b2986514; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_ebfa015f-9650-43a6-84ed-08e38b9b2866; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_eda283dd-544e-40b9-9ed1-8e354815ddf3; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_af09dd62-4843-4b40-9567-ef5ce1549926; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_5947828c-d033-4781-9756-956ada806ae8; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_fcdf35e2-8679-4648-919a-4181c2a9758f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9da17749-3a57-4edf-a968-bdc210b88fe4; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0805a900-b176-4457-bbf2-c08da090fb16; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9ac62e21-256c-4739-bac9-b55371ee76c6; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6a0f5b18-f2cc-40fb-909f-d519fbec3902; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_8f27c21f-7d60-47b1-afa2-9b4ef7bb530a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e5020e1c-efd9-46e1-83d2-2054d9585ea1; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_35b64b19-5344-49fa-ad46-df98f35307bb; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c969032f-8fed-4c46-bf74-3590d739698a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4733689e-fb01-4a71-af27-37604faefc30; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_1285b6c6-eb26-4c8c-b343-992618b1efdf; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_60fc4ce3-3a09-44c7-b91a-9ca3097a3cd2; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d79da588-f2cd-4720-8627-84c7642b9028; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_07f04272-f114-4122-8eaa-9d68dfe05365; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0c21ce35-6c50-4270-a214-379c08be06d7; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_544e150b-c47f-423b-aa54-2694a1813323; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_62cd4f1b-a5e0-4360-89ae-5806ab75b6e7; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_17969daa-f928-4f98-98bb-e1b98df2d570; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3de93f84-7fa6-4bd5-8730-c8720dc2b5c5; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_52e674be-379f-4045-bcac-98e399d8859c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4a3cb8f8-c37c-4789-8601-ec58b2facaa7; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d0de118b-b6bf-462c-bba8-a17b23861d20; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_20a868f2-5a40-4758-a324-407400e4f199; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_67b9d15f-7de5-49bf-8498-ce195863cc3f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_eaaf9f4a-e2c3-4867-b862-b1d439cd67db; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_dd110bf0-4593-4a5c-87b4-042c3b594934; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f4f97549-13c3-477b-b349-884882bbd9de; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6f978c6a-079b-46dd-bf99-ab5f74cad561; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d75afa53-0872-4366-8bb0-747743582114; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_aea6248e-678e-4dcb-a941-8bd47d382bdc; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_ec30def6-6373-4088-be0f-ef54b08280a4; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0713dfbc-9e0a-405e-acc7-767281137d32; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_b1428fbf-d951-4199-a44f-44371ed2c8e0; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3cd15dcb-c854-4a62-9b75-2facd0759e5c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_ea16e2c4-517a-471b-8413-c3518c503b45; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6bb5e417-a254-4812-8b43-b04c24f98dc9; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e1dc61ec-663b-4272-9393-bc7b73d5ffba; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f2378ad6-e3c1-4a15-891c-b707f15eaad4; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4a2165ad-27ef-48fc-9a68-5cf04d3bed67; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_324fd11e-0d4a-4cd3-b57c-fec37390c1a7; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d8dbae7c-90a0-4c4c-9d3d-ffa3c5d6ae54; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4633dd9b-d031-4001-b9e3-eecf44f3da05; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_83652095-93c0-47ec-a5a1-209399627528; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4dcf76de-64dd-4af8-901d-22e69f28936a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_28a92234-f2dc-4c80-90ba-7c789cd1f41c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c1c541c4-f981-44de-bf9d-b03b2316b8ad; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6062ec7d-4b16-41c7-9ebd-138a9aaf10f1; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d15df0f1-dd9b-4991-80b5-aed22c84035c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_cf969d26-89c5-409b-95f8-86392869caae; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9660000c-f5a6-485b-b6b4-196360665278; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_bc7408da-942c-4f77-a14e-456de85d3706; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f18d3747-d6fe-47d8-bfdc-5a74f0597c70; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_62922e2c-9db3-4172-8eeb-9a4317ae0545; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9cf4a145-42e8-4559-ad1b-5ffc58858c7d; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6e793d75-fa42-4c0f-8bef-874495bd6155; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_96bb8666-7f9e-4869-befd-2ca90bc7557e; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_abbc90ef-9250-4f90-830e-23b97c1ccc44; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_5acd8773-32d9-409a-ab32-c01010df94ab; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_fa9b4dce-a49a-46f4-b269-77e027acdd05; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_64a57abf-5f28-45cb-a072-3cb5a56504fe; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_1ecf33ac-653c-4174-85b7-a985bf148e54; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_51d9227e-fc30-4a86-9570-b3e73ede5591; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e47af1e9-c394-46f1-9e4a-37902f1e021c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6c6d6e87-34b5-4806-a61a-0942cda19dc5; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_246e9b35-6a0e-4684-ad62-d009d9f4aff3; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f37176af-732b-4290-9793-72f8f8aa11c3; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_16679478-c5a6-4545-94d3-e74d040315e2; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_fc10a8d7-9bb9-4065-9987-e8978d158604; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e3032d9b-5a5d-4662-885d-a7b0b52671e5; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4f367db8-214e-4486-92ff-0d7b6fd7301a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_34a26f09-2006-48e0-ac1c-e3352c576456; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c45ee4a3-1d4d-4723-ae34-5d6e6d6354b7; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_ac8fd9d7-72c2-4d65-9d88-a5c3d077fa97; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e83b5df3-5351-42e4-8343-7ad265816a61; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_25b23d13-d8ed-440d-9809-cd76ccac2ad9; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f3769139-d5e9-444b-81b9-e0ab40c74de8; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f8a18eb1-1d4d-40b8-ae7c-0e6a164f7e2a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_fb860107-7838-4700-8155-ed964d33f8bd; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_498513b1-610f-43fb-b64e-062163cc7889; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f2111097-3fb5-4bed-a8f8-aeb718a8acbc; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0f70e1fd-ea0f-4d51-8076-3e7e775ba143; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_6add071c-0881-493d-a2d4-bbadfc529631; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_1bea505c-bfbf-4282-99d7-e71783488a8a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_68b20e97-8d16-463f-b5a0-728e45f1f82d; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3db9ef73-fef2-4dee-87d6-00822d09d2ad; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_ad53071d-0806-4235-a6e9-d342fbdfe64c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f823e3ed-20aa-475f-9c95-31a9115dd9ad; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_ac0a0413-7ce9-49ca-8bbf-3a9ff40b5c98; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_376912a0-9988-4e45-9c93-871849ffda69; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2f9ec6c8-a0bc-49fc-81fa-bffd70022ea6; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f4955c9a-ff33-4cc3-8610-72950f7310f3; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3c1c6673-cae1-4770-a5df-4c3a2a2b53ed; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_85b61173-5815-4d89-a3b0-e3ff09228724; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_84d45059-99e5-4389-b226-2dbf64bac153; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2ddcaef1-c847-4498-ab50-91cc1939dd55; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_93ccf32c-d396-4b08-9888-461db73d4910; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_32391052-c4e7-4601-874e-d01c22901f00; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9f316b2c-3f8e-4d45-a048-fc5d747a7d66; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_c2f40c85-72f9-4b6d-9ba7-108d6c4da71a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_38b94459-fc63-402e-aeff-9baf78c13e28; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9ac749e5-e6c6-4554-b291-08cdac1f0d4f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_77a2184a-cc05-40ac-b4c2-4996d4eb7fd8; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_b4ac531b-527c-4d7d-b8c0-b3ea4a888b4a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3dcabcb2-df0c-41bd-bc13-3cfdf8b9b2fd; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_bda88e38-bb43-412f-ad67-4ca5fd4ade7d; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_bf708ebf-fdb3-45b6-b750-1e42d95c0a74; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2dea2afa-378b-4999-8141-03af7ed92ddc; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_de532fe1-fd5d-47bc-9c7c-c18c3099705d; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d558c2a7-5f93-4a6f-a81a-45cfc2d90976; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_ede9330c-f9d9-461f-a4df-37e3afd5e708; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_786cd59c-5db6-4ad2-ba46-21a2ba8257c1; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_313f8e68-8d9e-4fda-93c6-68e1a32480d3; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0bea4a61-8e08-45b0-955f-6887e26a79ba; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_39d4cc77-f95a-40ad-b910-d7684fc4aa84; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4194a098-7eaa-4d04-b81d-930102700268; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_3eb4505d-9f2e-4f66-9f0f-61103dc7e5ad; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2b39ff7d-4ce3-45b9-9c7d-6ec689275a6a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_57493864-b1e0-4997-a53c-d5056d1003ae; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_596c18c6-316d-4689-8c6b-1f919c6d140c; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_4e6c2f87-fb61-49ad-b46e-9c4aa77c599b; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_011d774c-e5bb-4862-920a-f2bfffc549dd; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0ebea776-168e-4e42-bf3f-17469de715a8; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_0c9464c8-a657-4e11-8b78-2263459b9f8d; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_42adc22f-9662-4085-8f68-e62febe042c8; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_937c76c9-4fc5-4092-95ea-be114387df0f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2a91e90e-cfbe-45e9-af3f-fe459be8be14; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_dba71153-6b5c-4303-a092-778413e230ec; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9198394d-0171-4178-854c-66763cda676b; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_88b5e1b7-780c-4bb5-b807-a7b1207f4d00; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_7b3474d9-31f6-42a3-a511-cf5af1478558; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_d2651d27-678c-42de-9142-cd805abbcfde; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_fae85440-41eb-4dcd-a8a6-089e2a40c554; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_1b2ef85a-6dda-4d46-8e0b-f9b5d6a42c46; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_acbd54a4-f16e-47ab-a87b-cd2cb15c8bb8; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_badb5a8b-6d25-4cbb-8502-f019d02de2bb; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_7a8f415e-875f-42ec-b561-7fab287bde17; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_e498b12a-7818-4ba7-91b6-a65b5a78121b; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f283f334-4014-4574-a05d-ada7602a543a; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9a22a387-29f2-4d9e-9422-6c1ea40a5ffd; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_5b5d101c-edd6-4457-ac8e-d35ee05e4482; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_2f62d2db-60cc-423f-9723-722111dd0804; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_9be9b9da-ba20-4d62-b9e9-3a45f8341f15; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f01a6e1b-97c4-4efa-942d-da54b9882c4f; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_f620810c-c02e-4e97-8b55-c02aca8533d6; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_af5720b6-9e67-4116-b9f4-db4c1b4f28bf; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Trace id: trace_30a934c3-e627-4c3a-8817-c3fd0a11c2bb; file: .ripcord/traces/e907b2d0-575d-4aeb-a14e-4ceb73268725-2026-12-23T02-00-24.787Z-98ab1ff7-afa0-484c-851a-701d09aa4080.json

Spend note: Spent estimates use stored settlements; open reservations are shown separately. This is not a bill; unrecorded usage is unknown.

Canary: {"metric":"new_reliability_rating","op":"GT","level":"ERROR","actual":"3","error":"1","period":1}

Canary: {"metric":"new_security_rating","op":"GT","level":"OK","actual":"1","error":"1","period":1}

Canary: {"metric":"new_maintainability_rating","op":"GT","level":"OK","actual":"1","error":"1","period":1}

Canary: {"metric":"new_duplicated_lines_density","op":"GT","level":"OK","actual":"0.0","error":"3","period":1}

Canary: {"metric":"new_security_hotspots_reviewed","op":"LT","level":"OK","actual":"100.0","error":"100","period":1}

<details><summary>Full commit ids</summary>

| Change | Commit |
| --- | --- |
| Base | ae312eea4e7132ca9fe551a36a0b0f4a11991411 |
| #7095 feat: reject body content types missing from route schema: original | 8a92f8872401bb03c5675c75212ac29eb9c35f2c |
| #7095 feat: reject body content types missing from route schema: final | 5544aad9d9a7f962cf60e09447edfb6be38ac253 |
| #7299 feat!: move the serializerOpts option to schemaController.serializerOptions: original | 60a02dc6f6215cacd232748e1179fff6ac734ac8 |
| #7299 feat!: move the serializerOpts option to schemaController.serializerOptions: final | 75905ccff1b81e1823905cc5694face83f7ec63d |
| #7388 feat!: normalize body and response schema content type keys: original | 823281459d16e34e69bea3c72d013348b0a3c979 |
| #7388 feat!: normalize body and response schema content type keys: final | 45ee9bdbabad56294fc5a693eed70e07544b48be |
| #7367 fix(schema): allow \`false\` as a body content type schema: original | 4412a34ce3a0993c2680205fa14c8d85e30c5caa |
| #7367 fix(schema): allow \`false\` as a body content type schema: final | 6e9e354b42a32b834ea0223776da5894ee26ce89 |
| #7388 feat!: normalize body and response schema content type keys | 823281459d16e34e69bea3c72d013348b0a3c979 |
| #7356 perf: keep route contexts on a single hidden class: original | 854a500a4c1ff1e525e238566e55682bf59bb069 |
| #7356 perf: keep route contexts on a single hidden class: final | 4c33e180e8e15c3795bacef0abe906aaae70ac89 |
| 8a92f8872401bb03c5675c75212ac29eb9c35f2c feat: reject body content types missing from route schema (#7095) | 8a92f8872401bb03c5675c75212ac29eb9c35f2c |
| #7097 feat!: enable routerOptions.compile by default: original | b7b06cf4ff8d1c0d150078640053c7329edfb521 |
| #7097 feat!: enable routerOptions.compile by default: final | e525c9624a3047cc6249a87a25c29a1b7cad895d |
| 6866f50c18db58aed40043ae4870076f2581a840 Coalesce small chunks as they arrive while reading a request body so the memory retained by a ...: original | 6866f50c18db58aed40043ae4870076f2581a840 |
| 6866f50c18db58aed40043ae4870076f2581a840 Coalesce small chunks as they arrive while reading a request body so the memory retained by a ...: final | 4eef3b5a7bd3e48e24838e7537db411a4253fca1 |
| #7217 fix: reject a handlerTimeout above the Node.js timer limit: original | 2ada4bea78ebeab3aec075cc3d104c2811bb7823 |
| #7217 fix: reject a handlerTimeout above the Node.js timer limit: final | 5d2660c68e8c9a4c5e4383442ee6056f977ed342 |
| b7b06cf4ff8d1c0d150078640053c7329edfb521 feat!: enable routerOptions.compile by default (#7097) | b7b06cf4ff8d1c0d150078640053c7329edfb521 |
| #7381 fix(404): route unknown HTTP/2 methods to the not-found handler: original | af612e69ae7fcd8bdc797e53922dc11f9066e663 |
| #7381 fix(404): route unknown HTTP/2 methods to the not-found handler: final | 946652a7c809b6130bde450b30ec47b9b6f6d482 |
| #7243 fix(logger): route all internal log lines through LogController: original | eb0875825a3924abc8283cfaaaf8ea7a00cd22a4 |
| #7243 fix(logger): route all internal log lines through LogController: final | b24e6aeb83ceb96ea02c8fcfa5cb879f8f33dd9e |
| 9132a24c558607a6b1f555c857265dcd01e486b1 Merge commit from fork | 9132a24c558607a6b1f555c857265dcd01e486b1 |
| 99ebcf0b14aa159a65ba5a47f653d4bca22dad87 fix(reply): release stream payloads sent after the http2 stream closed (#7343) | 99ebcf0b14aa159a65ba5a47f653d4bca22dad87 |
| #7132 feat!: fail closed when a response content type is not declared in the content map: original | 585daad3c6e816901b43e903c53648d324522a10 |
| #7132 feat!: fail closed when a response content type is not declared in the content map: final | 6d4ea2800cec3a9facc7a80b31eda664e346ce77 |
| 81778e138fe564e8e847162614e443a65f5bffa2 perf: do not read req.headers in the route handler (#7380) | 81778e138fe564e8e847162614e443a65f5bffa2 |
| 823281459d16e34e69bea3c72d013348b0a3c979 feat!: normalize body and response schema content type keys (#7388) | 823281459d16e34e69bea3c72d013348b0a3c979 |
| #7380 perf: do not read req.headers in the route handler: original | 81778e138fe564e8e847162614e443a65f5bffa2 |
| #7380 perf: do not read req.headers in the route handler: final | 31cabd8e36f6a41d08ab12a2bfa2d0d0e2e9f187 |
| 028b4ef3bb7b0298b3b4996db16a7cf9b1b53b52 fix: abort streaming response when handlerTimeout fires after headers sent: original | 028b4ef3bb7b0298b3b4996db16a7cf9b1b53b52 |
| 028b4ef3bb7b0298b3b4996db16a7cf9b1b53b52 fix: abort streaming response when handlerTimeout fires after headers sent: final | 66d3339305c14d115cef952bca5dc625d684a703 |
| 35c32375731c111439682b2f9e6e0baed2694269 fix(validation): lowercase header names in propertyNames enum/const: original | 35c32375731c111439682b2f9e6e0baed2694269 |
| 35c32375731c111439682b2f9e6e0baed2694269 fix(validation): lowercase header names in propertyNames enum/const: final | ea00406b761ed57cb1c5029e8e7466b9067e47c7 |
| #7343 fix(reply): release stream payloads sent after the http2 stream closed: original | 99ebcf0b14aa159a65ba5a47f653d4bca22dad87 |
| #7343 fix(reply): release stream payloads sent after the http2 stream closed: final | d18d016e490f5e2403049eba8504bf92189c7ed7 |
| #6929 fix: remove error when HTTP QUERY request has empty body: original | bc25b7499acedb803ef3cef644d0d56cf4e7c725 |
| #6929 fix: remove error when HTTP QUERY request has empty body: final | e9cc47a1258b88e5346f3ec6740d35fb7290339e |
| #7049 perf: decode string bodies once instead of per chunk: original | e6860c59fcf46653d690bb5890b189732023d5b9 |
| #7049 perf: decode string bodies once instead of per chunk: final | f203bbb8d2e44273701e2461b731f6f9d0b9bbe0 |
| 6866f50c18db58aed40043ae4870076f2581a840 Merge commit from fork | 6866f50c18db58aed40043ae4870076f2581a840 |
| #7027 fix: omit response body for 205 and 304 responses: original | 7cd35164c1fc71eac0f42178a6ef017dde8383f7 |
| #7027 fix: omit response body for 205 and 304 responses: final | 855b3407d3e763cb371790cbc1818e7cab99e9db |
| 13d61c5fda19b7637b7a97ecd6a439abd83b2add Merge commit from fork: original | 13d61c5fda19b7637b7a97ecd6a439abd83b2add |
| 13d61c5fda19b7637b7a97ecd6a439abd83b2add Merge commit from fork: final | 8b4001622d637a18d856c80770649f34844b1141 |
| #7018 perf: avoid redundant request-part reads during validation: original | d266f833f2bff34c6115c026e461b682e94d0b9c |
| #7018 perf: avoid redundant request-part reads during validation: final | c9a677114b5682648c7b969a53264ea3ff91f527 |
| #7366 perf(reply): reuse payload byte length for HTTP/2 chunking: original | cb07046b8a75f6ad6708e737e8a5b87b4e9d522d |
| #7366 perf(reply): reuse payload byte length for HTTP/2 chunking: final | 6b5b55fddb7794343a3215e0f591b1e3b37c0e76 |
| #7012 perf: reduce content-type parser overhead: original | d1dd8902ad972703b81a6f0e8395bb10dfd80b5f |
| #7012 perf: reduce content-type parser overhead: final | be58e5c9b89208d0994cd94f209a9a6af2b936f0 |
| a34c3e530ffcbe3740b044a1599bea77ccc71d67 fix(validation): do not unwrap async validator results: original | a34c3e530ffcbe3740b044a1599bea77ccc71d67 |
| a34c3e530ffcbe3740b044a1599bea77ccc71d67 fix(validation): do not unwrap async validator results: final | 7cd665e59230990565f49a62738921607e7d696e |
| #7365 perf(request): resolve the host once per hostname lookup: original | 21c4f7d9e935e369cb12123f25de1f4bd2b74483 |
| #7365 perf(request): resolve the host once per hostname lookup: final | b6b29133091bb874c64f08c31fb82cfbc2f13c39 |
| 0c170ca13f70aafa8ade685406c913591900e1f4 fix(validation): compile boolean false request schemas: original | 0c170ca13f70aafa8ade685406c913591900e1f4 |
| 0c170ca13f70aafa8ade685406c913591900e1f4 fix(validation): compile boolean false request schemas: final | 4a0715ff7dd0bb54504f8cbf9436a6064dd41a10 |
| 3aa8dfd7298c6e02399a7b3c29c637eb092dc9ef fix(validation): normalize header names in every schema subschema: original | 3aa8dfd7298c6e02399a7b3c29c637eb092dc9ef |
| 3aa8dfd7298c6e02399a7b3c29c637eb092dc9ef fix(validation): normalize header names in every schema subschema: final | e662c6c1f8ad59b8456148d3a7ab779a2fbd2f42 |
| 0c170ca13f70aafa8ade685406c913591900e1f4 fix(validation): compile boolean false request schemas | 0c170ca13f70aafa8ade685406c913591900e1f4 |
| 35c32375731c111439682b2f9e6e0baed2694269 Merge commit from fork | 35c32375731c111439682b2f9e6e0baed2694269 |
| #7357 perf(route): batch route initialization in one preReady listener: original | 4533d76f7ad4ed619a3c135eea8eb6966cc46f3f |
| #7357 perf(route): batch route initialization in one preReady listener: final | e532577150f5a26f146c7b6d829502e3bf4c3d10 |
| 9493c0fb716cb7eb7c3568702912e3abb92f3193 fix(validation): preserve coerced root values: original | 9493c0fb716cb7eb7c3568702912e3abb92f3193 |
| 9493c0fb716cb7eb7c3568702912e3abb92f3193 fix(validation): preserve coerced root values: final | f8db06b8800eaf08f6042b4887cc41c9a290d439 |
| d266f833f2bff34c6115c026e461b682e94d0b9c perf: avoid redundant request-part reads during validation (#7018) | d266f833f2bff34c6115c026e461b682e94d0b9c |
| af079bd4c60c3cbebedc7640517d7288468fb5eb fix: disable numeric trustProxy hop-count trust: original | af079bd4c60c3cbebedc7640517d7288468fb5eb |
| af079bd4c60c3cbebedc7640517d7288468fb5eb fix: disable numeric trustProxy hop-count trust: final | 41a6c4b468b926f86bd24aec360ee741c2029f29 |
| #7358 perf: cache the normalized media type on first access: original | ae078e91aed15d680bdcf6fa61ec1afd3a0bfb0e |
| #7358 perf: cache the normalized media type on first access: final | 91967db58fe4ef2935155c143911fecadf582fed |
| #6942 fix(content-type): return undefined for invalid media types: original | 15c2fb1933461f846a6160923a2bc4e091039826 |
| #6942 fix(content-type): return undefined for invalid media types: final | 26211404cd3d63d6e1a614f3d435aae35cf8b8cd |
| #6932 feat: add \`Reply.prototype.mediaType\`: original | eaff726a68c629c1aedc99f96b3c4b95dfdb38d1 |
| #6932 feat: add \`Reply.prototype.mediaType\`: final | not recorded |
| 9132a24c558607a6b1f555c857265dcd01e486b1 fix: discard stale responses when the handler timeout fires: original | 9132a24c558607a6b1f555c857265dcd01e486b1 |
| 9132a24c558607a6b1f555c857265dcd01e486b1 fix: discard stale responses when the handler timeout fires: final | b236d5014611567f22785bdb823910a706f93e93 |
| #6911 refactor(types)!: remove ResSerializerReply type: original | 2808d207d93c5b56d5ed9cf02ada65c15bb6e8f8 |
| #6911 refactor(types)!: remove ResSerializerReply type: final | 0cd253a6673384e94658594a0a320b7311fe46ec |
| #6909 refactor!: remove FSTDEP025: original | bd3e246de0c107bb9b1f87666a67efd36dbd5da1 |
| #6909 refactor!: remove FSTDEP025: final | 50839e77fdde5277cbd975390f2243ab07fe97b5 |
| 35c32375731c111439682b2f9e6e0baed2694269 Merge commit from fork | 35c32375731c111439682b2f9e6e0baed2694269 |
| #7287 fix(reply): do not forward hop-by-hop and stale framing headers from a Response: original | 7beeccfb44f6608aeb21e307e29acbb2a80c8504 |
| #7287 fix(reply): do not forward hop-by-hop and stale framing headers from a Response: final | 79030f4dc74b94072f051534750e39dd36073d5c |
| #6912 refactor!: remove FSTDEP024 deprecation: original | 63ef53497c52c3b4fdb8c5e0c1b6b14dd5a424fc |
| #6912 refactor!: remove FSTDEP024 deprecation: final | not recorded |
| #6913 refactor!: remove FSTDEP023 deprecation: original | 7df35fb8b4238d64086479c3f4caba28f24e418f |
| #6913 refactor!: remove FSTDEP023 deprecation: final | 324085483d3cc9d242f531a0733802c6b4f19ff8 |
| 35c32375731c111439682b2f9e6e0baed2694269 Merge commit from fork | 35c32375731c111439682b2f9e6e0baed2694269 |
| 63ef53497c52c3b4fdb8c5e0c1b6b14dd5a424fc refactor!: remove FSTDEP024 deprecation (#6912) | 63ef53497c52c3b4fdb8c5e0c1b6b14dd5a424fc |
| b7b06cf4ff8d1c0d150078640053c7329edfb521 feat!: enable routerOptions.compile by default (#7097) | b7b06cf4ff8d1c0d150078640053c7329edfb521 |
| 54af3f2ad67ef21a19049837d87d558e00c85c1f When an async hook returns \`reply\`, the thenable only resolves once the underlying response stream ...: original | 54af3f2ad67ef21a19049837d87d558e00c85c1f |
| 54af3f2ad67ef21a19049837d87d558e00c85c1f When an async hook returns \`reply\`, the thenable only resolves once the underlying response stream ...: final | c27a6173567261e1cbb859f688c133caf1db6f10 |
| #6908 refactor!: remove fstdep022: original | b8cb861f155edf559e618af818f6b8f486ceb090 |
| #6908 refactor!: remove fstdep022: final | not recorded |
| #6915 refactor!: disable error handler overrides by default: original | bdb13216b0de652630593fdb6edfb94eb34cce13 |
| #6915 refactor!: disable error handler overrides by default: final | 786526cc63018752907747bc1e424ca06f3dc111 |
| b7b06cf4ff8d1c0d150078640053c7329edfb521 feat!: enable routerOptions.compile by default (#7097) | b7b06cf4ff8d1c0d150078640053c7329edfb521 |
| #7295 fix(content-type): reject malformed parameter sections: original | 724c9f9b05a6edd1c700e2cb771bad0505750b7d |
| #7295 fix(content-type): reject malformed parameter sections: final | b7b35c3982b15dde088978b044206734dbaae819 |
| #7388 feat!: normalize body and response schema content type keys | 823281459d16e34e69bea3c72d013348b0a3c979 |
| #6897 refactor(types)!: remove deprecated FastifyPlugin type: original | 1d1cf69d0aa85a36fdc20553d38cfee06ebc75c2 |
| #6897 refactor(types)!: remove deprecated FastifyPlugin type: final | dec334bbbc0ac1d2a773a012051d64e7e24f19ef |
| #6845 fix: clear trailer state when removing all trailers: original | 7299a57d3fdce7da49f2c6d19ba08dc673e53f22 |
| #6845 fix: clear trailer state when removing all trailers: final | a5f7eec10ca5d5205d4191248c81187bb838fc2b |
| #6990 fix: key the serialization cache by httpStatus and contentType: original | 34402707b7743e11e58de0c05f03b455ae7cee41 |
| #6990 fix: key the serialization cache by httpStatus and contentType: final | b5dd2494f8c34ec6ced06ce4257acbf1f0783c9e |
| #6879 fix: add http method override warning: original | 0e9a3b35d8b13c9f261bf29bef46168a5d43c28f |
| #6879 fix: add http method override warning: final | 0aa57285d513117e51209f85e5cc8b0d9fe0e025 |
| #6865 fix: honor quoted-string in Content-Type parameter values: original | 29bdcbb91f1318dc90ae8c0e52ab6f4e13c42744 |
| #6865 fix: honor quoted-string in Content-Type parameter values: final | 18f643d40d8ab457c856d9e607685f5a8a112002 |
| #7295 fix(content-type): reject malformed parameter sections | 724c9f9b05a6edd1c700e2cb771bad0505750b7d |
| 724c9f9b05a6edd1c700e2cb771bad0505750b7d fix(content-type): reject malformed parameter sections (#7295) | 724c9f9b05a6edd1c700e2cb771bad0505750b7d |
| #7270 fix(server): do not crash when the interface list cannot be enumerated: original | c38830f1c658e11d0599ad15cf226f4f7ace7091 |
| #7270 fix(server): do not crash when the interface list cannot be enumerated: final | 6937fd227a35e18d6f7a2e603e1fc4cefb585f6d |
| #6881 fix: uncatchable throws in writeHead when using async hook: original | 01ca8393b9d10a897f0d2daedbe2f9eb90076ef5 |
| #6881 fix: uncatchable throws in writeHead when using async hook: final | e34988063bbea20bf9398fc914656a50617e685b |
| #6854 perf: reuse cached content types for response serialization: original | 97d10c26a3f5ba59a24c630d31c29335da64d540 |
| #6854 perf: reuse cached content types for response serialization: final | 7175e340e520b323f2c0107ec1d910a229ff5a58 |
| #7250 fix: configure the router with the validated boolean router options: original | a94dc370a08975eeb41597e4aa7f4202bcf8942c |
| #7250 fix: configure the router with the validated boolean router options: final | 4594bd5f97795b021181b42924cce40f784d0efb |
| #6832 feat: rfc10008 http query method: original | 6e680c3e8150071be96cba6b30e1d74487559b54 |
| #6832 feat: rfc10008 http query method: final | 1612dd716f6976b316b647af1eab5dead7f3a6af |
| 2cbb98e25f75e23cf8dafedc9a111943f2888669 perf!: create default validation errors without a stack trace (#7057) | 2cbb98e25f75e23cf8dafedc9a111943f2888669 |
| bc25b7499acedb803ef3cef644d0d56cf4e7c725 fix: remove error when HTTP QUERY request has empty body (#6929) | bc25b7499acedb803ef3cef644d0d56cf4e7c725 |
| #6680 fix: derive request.port from request.host: original | 6ac2e953705312d0ac8776166b96f509dd153613 |
| #6680 fix: derive request.port from request.host: final | 284f4db2170b9b5ed5b1ad30f235bc593899c106 |
| 05869c5cca5964776fdb61230ac60c5fa297f593 perf(request): hoist port regex to module level (#7110) | 05869c5cca5964776fdb61230ac60c5fa297f593 |
| #7233 fix: use "URI Too Long" as the error label for FST_ERR_MAX_PARAM_LENGTH: original | 6de5abedb24424f0e8fa3612035d212d580f8d90 |
| #7233 fix: use "URI Too Long" as the error label for FST_ERR_MAX_PARAM_LENGTH: final | 367c0ff8f2d07871d499ab62290312c138e036b0 |
| #6831 perf: reduce per-request overhead in the request lifecycle: original | 5f4871f931d45d576bc3385cd1e95f0d668abf4f |
| #6831 perf: reduce per-request overhead in the request lifecycle: final | faaac8a928e2f1b7e219f35c2d97c645c9e5b366 |
| #6830 fix: use ContentType to detect \`json\` and \`charset\` in reply.send: original | 6f63ce9324b7368ac8beff1f385b31addce35c2d |
| #6830 fix: use ContentType to detect \`json\` and \`charset\` in reply.send: final | 36811195c8e5b711c6df52a0ee4beaf4ff6e5d1d |
| #6865 fix: honor quoted-string in Content-Type parameter values | 29bdcbb91f1318dc90ae8c0e52ab6f4e13c42744 |
| #7295 fix(content-type): reject malformed parameter sections | 724c9f9b05a6edd1c700e2cb771bad0505750b7d |
| #6854 perf: reuse cached content types for response serialization | 97d10c26a3f5ba59a24c630d31c29335da64d540 |
| 0d945819bebc08f4ca666d8283c03a26ed9706a0 perf: use a FIFO cache for parsed content-types (#7071) | 0d945819bebc08f4ca666d8283c03a26ed9706a0 |
| 81778e138fe564e8e847162614e443a65f5bffa2 perf: do not read req.headers in the route handler (#7380) | 81778e138fe564e8e847162614e443a65f5bffa2 |
| 823281459d16e34e69bea3c72d013348b0a3c979 feat!: normalize body and response schema content type keys (#7388) | 823281459d16e34e69bea3c72d013348b0a3c979 |
| eaff726a68c629c1aedc99f96b3c4b95dfdb38d1 feat: add \`Reply.prototype.mediaType\` (#6932) | eaff726a68c629c1aedc99f96b3c4b95dfdb38d1 |
| 7e0c8febb2a1ba4d55309cdc2ccd51694eca46d3 fix(route): apply prefixTrailingSlash to HEAD routes declared explicitly: original | 7e0c8febb2a1ba4d55309cdc2ccd51694eca46d3 |
| 7e0c8febb2a1ba4d55309cdc2ccd51694eca46d3 fix(route): apply prefixTrailingSlash to HEAD routes declared explicitly: final | a5cfaea3dfd051ae9ead9448707f66a531454fcf |
| #6580 feat: introduce log controller layer: original | 75d74e1af74598deb18f2c052d64f815a5eec8f8 |
| #6580 feat: introduce log controller layer: final | 957fd81e036b9d18b1157fbe0b4c24ae68f914c9 |
| 63ef53497c52c3b4fdb8c5e0c1b6b14dd5a424fc refactor!: remove FSTDEP024 deprecation (#6912) | 63ef53497c52c3b4fdb8c5e0c1b6b14dd5a424fc |
| 7df35fb8b4238d64086479c3f4caba28f24e418f refactor!: remove FSTDEP023 deprecation (#6913) | 7df35fb8b4238d64086479c3f4caba28f24e418f |
| 9132a24c558607a6b1f555c857265dcd01e486b1 Merge commit from fork | 9132a24c558607a6b1f555c857265dcd01e486b1 |
| 99ebcf0b14aa159a65ba5a47f653d4bca22dad87 fix(reply): release stream payloads sent after the http2 stream closed (#7343) | 99ebcf0b14aa159a65ba5a47f653d4bca22dad87 |
| 9eaef5123b8824ac64e2b30692e78320d3bb8987 fix: pass null instead of undefined to requestCompleted on success (#6837) | 9eaef5123b8824ac64e2b30692e78320d3bb8987 |
| b8cb861f155edf559e618af818f6b8f486ceb090 refactor!: remove fstdep022 (#6908) | b8cb861f155edf559e618af818f6b8f486ceb090 |
| d26726333fd93637b614b7bea611bdfc0406a50f style(types): enforce max line length (#6864) | d26726333fd93637b614b7bea611bdfc0406a50f |
| eb0875825a3924abc8283cfaaaf8ea7a00cd22a4 fix(logger): route all internal log lines through LogController (#7243) | eb0875825a3924abc8283cfaaaf8ea7a00cd22a4 |
| #6753 fix: make hasRequestDecorator/hasReplyDecorator recognize constructor-assigned built-in properties: original | cc8d9a3c961d65cb1a39c4142ce63285d2de1e3c |
| #6753 fix: make hasRequestDecorator/hasReplyDecorator recognize constructor-assigned built-in properties: final | b5c18a565ad18dfa15bda6b2b37d7d240d535280 |
| 27938ac777c15482a81881b29f86c82b025f7fae fix: recognize constructor-assigned built-in properties as decorator dependencies (#6892) | 27938ac777c15482a81881b29f86c82b025f7fae |
| #7155 feat(route): identify generated HEAD routes in onRoute: original | 6c14896e67dd299ce277d667f220ceb23b20d277 |
| #7155 feat(route): identify generated HEAD routes in onRoute: final | 151104eb7b1500985d333002f016b24b2841d34f |
| 7e0c8febb2a1ba4d55309cdc2ccd51694eca46d3 fix(route): apply prefixTrailingSlash to HEAD routes declared explicitly | 7e0c8febb2a1ba4d55309cdc2ccd51694eca46d3 |
| #6799 fix: clear socket.\_meta after response to prevent keep-alive leaks: original | 8b9c07b645a8156c23a1d2619267fc84ea879250 |
| #6799 fix: clear socket.\_meta after response to prevent keep-alive leaks: final | 7f12282937e3f07b06602622f3f444b185ccdc83 |
| #6774 fix: replace AssertionError with FST_ERR_PLUGIN_DEPENDENCY_NOT_REGISTERED in checkDependencies: original | c647de44cceaf8ec6ce81796374ff6ffd944d873 |
| #6774 fix: replace AssertionError with FST_ERR_PLUGIN_DEPENDENCY_NOT_REGISTERED in checkDependencies: final | 936d12e46aa4fc07c6961f1d882b8560677867ac |
| #7183 fix(validation): case-normalize header schemas with a registered $id: original | 728056175a3ad99e563aac002af30c9f213fd2e2 |
| #7183 fix(validation): case-normalize header schemas with a registered $id: final | f482e4f7a159a86a3fb9c6af52d2443084ef63ec |
| #6746 fix: chunk large HTTP/2 buffer replies: original | 2bf4265b991aa4c9a2d3886882be6f062338c7bc |
| #6746 fix: chunk large HTTP/2 buffer replies: final | d9cfcc85e94ae682baf6a0aa2a2286391e93b4ca |
| 13d61c5fda19b7637b7a97ecd6a439abd83b2add Merge commit from fork | 13d61c5fda19b7637b7a97ecd6a439abd83b2add |
| cb07046b8a75f6ad6708e737e8a5b87b4e9d522d perf(reply): reuse payload byte length for HTTP/2 chunking (#7366) | cb07046b8a75f6ad6708e737e8a5b87b4e9d522d |
| #6458 fix: enable diagnostics tracking for async error handlers: original | 6d202c6203f33ceb709dbcf6311b2d7152a8a057 |
| #6458 fix: enable diagnostics tracking for async error handlers: final | 32f7287c4c2751d99656fba1ffdab1946704bd51 |
| 75d74e1af74598deb18f2c052d64f815a5eec8f8 feat: introduce log controller layer (#6580) | 75d74e1af74598deb18f2c052d64f815a5eec8f8 |
| 8a92f8872401bb03c5675c75212ac29eb9c35f2c feat: reject body content types missing from route schema (#7095) | 8a92f8872401bb03c5675c75212ac29eb9c35f2c |
| #7124 fix(decorators): evaluate instance getters once in getDecorator: original | 2a64ae1627d78fe1f22fb021a7e5763581384473 |
| #7124 fix(decorators): evaluate instance getters once in getDecorator: final | 5c096e65a30f4dab9b82743aa470e932088042db |
| #6684 fix: guard forwarded host and protocol on socket presence: original | 21b4c3c101038030e552ad2cfcca3f43a349f464 |
| #6684 fix: guard forwarded host and protocol on socket presence: final | 1b4915021257db9876cf13a0ed21fb5c48a8ee92 |
| 4a3e325483a06d5fb7773c6804407752a4507c1b perf: read the merged headers once in the trust proxy getters (#7039) | 4a3e325483a06d5fb7773c6804407752a4507c1b |
| #6665 fix(types): allow request.getValidationFunction() to return undefined: original | 9bbf60978d013c26663b7be8031ecc12e6db12bd |
| #6665 fix(types): allow request.getValidationFunction() to return undefined: final | 73fa6e2e67a4a8c415fd285d81d94433d7f28f82 |
| 5c1f3935e43b35679c71ea7a65275a348d1efbd1 fix(types): add logSerializers to RouteShorthandOptions: original | 5c1f3935e43b35679c71ea7a65275a348d1efbd1 |
| 5c1f3935e43b35679c71ea7a65275a348d1efbd1 fix(types): add logSerializers to RouteShorthandOptions: final | 85c60616093730664b543c92458947f617c6fe2e |
| #6685 fix: use ContentType parser for response schema lookup: original | c06fc06d33e66354cf6f5dc000b1ef2002a5eb96 |
| #6685 fix: use ContentType parser for response schema lookup: final | 60a0692fbd741a0af9587ebc018f16c003de9f54 |
| 585daad3c6e816901b43e903c53648d324522a10 feat!: fail closed when a response content type is not declared in the content map (#7132) | 585daad3c6e816901b43e903c53648d324522a10 |
| 6c69050523defc982e231e616a66be8b291ee73f perf: defer ContentType parsing in getSchemaSerializer until needed (#6692) | 6c69050523defc982e231e616a66be8b291ee73f |
| 97d10c26a3f5ba59a24c630d31c29335da64d540 perf: reuse cached content types for response serialization (#6854) | 97d10c26a3f5ba59a24c630d31c29335da64d540 |
| #6523 fix: validate invalid route logLevel at registration: original | 2ae3e1d73491c023080efed566204c470cb49fd0 |
| #6523 fix: validate invalid route logLevel at registration: final | 7fa4b70156be67add84b49143556531fe39624cb |
| #6842 fix(types): allow socket path strings in addresses: original | ce41dc0fbb4ed75e9a42f3972ac896333f6a7396 |
| #6842 fix(types): allow socket path strings in addresses: final | 0ad1abe90f470b05b75e833cb287a65d1d9af788 |
| #6653 feat: add request.mediaType: original | 890ab7578f14730b2fed6de43acfeee19da1a3e4 |
| #6653 feat: add request.mediaType: final | 6bc51e3597ea2146ee5c890588d2ab0d41f0147f |
| 4965daceab71462e38156acdcf8ef535ddf35df0 perf: cache parsed ContentType objects in ContentTypeParser (#6694) | 4965daceab71462e38156acdcf8ef535ddf35df0 |
| 6d202c6203f33ceb709dbcf6311b2d7152a8a057 fix: enable diagnostics tracking for async error handlers (#6458) | 6d202c6203f33ceb709dbcf6311b2d7152a8a057 |
| 6f63ce9324b7368ac8beff1f385b31addce35c2d fix: use ContentType to detect \`json\` and \`charset\` in reply.send (#6830) | 6f63ce9324b7368ac8beff1f385b31addce35c2d |
| 823281459d16e34e69bea3c72d013348b0a3c979 feat!: normalize body and response schema content type keys (#7388) | 823281459d16e34e69bea3c72d013348b0a3c979 |
| 8a92f8872401bb03c5675c75212ac29eb9c35f2c feat: reject body content types missing from route schema (#7095) | 8a92f8872401bb03c5675c75212ac29eb9c35f2c |
| 3ce3ae6752dbed672759856081af9cb1e2733105 Merge commit from fork: original | 3ce3ae6752dbed672759856081af9cb1e2733105 |
| 3ce3ae6752dbed672759856081af9cb1e2733105 Merge commit from fork: final | d399e0d29bff29c6126a3356f5a5af0e180eafdd |
| #7121 feat(hooks): support disposables in onClose hook: original | 5d4c23352d90c2474bfaf1a0d530c86b699cb795 |
| #7121 feat(hooks): support disposables in onClose hook: final | db86d9ba414e433671ad3cacc2c2b4beb1673d45 |
| #6613 fix: restore trustProxy function for number and string types, add null check for socketAddr: original | 8dee9be05ebf683cd212aeff1d294f6ea1ec405c |
| #6613 fix: restore trustProxy function for number and string types, add null check for socketAddr: final | not recorded |
| #6603 Fix port parsing: original | 39f0f24233cf6da2fef48551f51be2f589f7d5d0 |
| #6603 Fix port parsing: final | c976093c23103704edb82d3242838ba187323f58 |
| 05869c5cca5964776fdb61230ac60c5fa297f593 perf(request): hoist port regex to module level (#7110) | 05869c5cca5964776fdb61230ac60c5fa297f593 |
| #7057 perf!: create default validation errors without a stack trace: original | 2cbb98e25f75e23cf8dafedc9a111943f2888669 |
| #7057 perf!: create default validation errors without a stack trace: final | 76ad312918c16c12dbcf51d8595d43a2a2a05f30 |
| 4e1db5bd0012ccf63a49ff105a63e25981b9a747 fix: gate host and protocol getters on proxy trust function: original | 4e1db5bd0012ccf63a49ff105a63e25981b9a747 |
| 4e1db5bd0012ccf63a49ff105a63e25981b9a747 fix: gate host and protocol getters on proxy trust function: final | 9f3317e4cf0663cb132cc4efa1f135cad44ca7c2 |
| 4a3e325483a06d5fb7773c6804407752a4507c1b perf: read the merged headers once in the trust proxy getters (#7039) | 4a3e325483a06d5fb7773c6804407752a4507c1b |
| #6589 types: Allow port to be null in request type definition: original | 9cc5187be2dc7c38fd68d0d43541f16ed6d1e1ad |
| #6589 types: Allow port to be null in request type definition: final | 5caabf4ecf3776763ab2a96d1bf6ce91e35e093e |
| #7118 fix: contain synchronous throws from custom content type parsers: original | 37df44a421817e7bb048fce834bf691abb0999d6 |
| #7118 fix: contain synchronous throws from custom content type parsers: final | 54b7ff70c1ab7c1c1a92315ea3c11666c428a427 |
| #6521 feat: First-class support for handler-level timeouts: original | f376f6082b5ddfe5ea96fdd3d98a66377b6bb4c2 |
| #6521 feat: First-class support for handler-level timeouts: final | not recorded |
| #6514 fix(types): accept async route hooks in shorthand options: original | c4a6e78e5d7727b0d4323be75623f7815869b5da |
| #6514 fix(types): accept async route hooks in shorthand options: final | 50105782e3684c97d4b657301e366bdf13deafd8 |
| 09b4a17a12a67407a4131d48c26a0dc309c55ecf fix(types): restore this context in route shorthand hooks (#6975) | 09b4a17a12a67407a4131d48c26a0dc309c55ecf |
| d26726333fd93637b614b7bea611bdfc0406a50f style(types): enforce max line length (#6864) | d26726333fd93637b614b7bea611bdfc0406a50f |
| #7089 fix: clamp error statusCode between 400 and 599 with 500 fallback: original | 9e9f61a6bf092bbd3cf8d10b792432aa8be085af |
| #7089 fix: clamp error statusCode between 400 and 599 with 500 fallback: final | a369db5b147b507dc3a4a173d9c98eb2a2356579 |
| #6515 fix: avoid mutating shared routerOptions across instances: original | b4db85b665ac99a809c633b7564d49c8a4c2c5c9 |
| #6515 fix: avoid mutating shared routerOptions across instances: final | d1fc32f2aa3abdc098ec5db618b86b98aff187b2 |
| eb11156396f6a5fedaceed0140aed2b7f026be37 Merge commit from fork: original | eb11156396f6a5fedaceed0140aed2b7f026be37 |
| eb11156396f6a5fedaceed0140aed2b7f026be37 Merge commit from fork: final | b604ead6a2a80a67b1fc7f18f11b6810eaf6b3f2 |
| #6953 fix(reply): send stream trailers after the stream actually finishes: original | a479a7ce59f99b6f5a0d20f0745dbd16a3906c09 |
| #6953 fix(reply): send stream trailers after the stream actually finishes: final | dd07423a94c246b69bd3f1c2d9ff45663b10988a |
| #6444 perf: use native WebStream API instead of Readable.fromWeb wrapper: original | c89945df8b6ec3507ba0fc444d561bac010a949a |
| #6444 perf: use native WebStream API instead of Readable.fromWeb wrapper: final | 5f945785820145a8358459ef8e4dac817db29a33 |
| 75d74e1af74598deb18f2c052d64f815a5eec8f8 feat: introduce log controller layer (#6580) | 75d74e1af74598deb18f2c052d64f815a5eec8f8 |
| 99ebcf0b14aa159a65ba5a47f653d4bca22dad87 fix(reply): release stream payloads sent after the http2 stream closed (#7343) | 99ebcf0b14aa159a65ba5a47f653d4bca22dad87 |
| eb0875825a3924abc8283cfaaaf8ea7a00cd22a4 fix(logger): route all internal log lines through LogController (#7243) | eb0875825a3924abc8283cfaaaf8ea7a00cd22a4 |
| eb11156396f6a5fedaceed0140aed2b7f026be37 Merge commit from fork | eb11156396f6a5fedaceed0140aed2b7f026be37 |
| #5732 feat: implement conditional request logging: original | 1b3381e73a423b54563c8207b31017a3381aa122 |
| #5732 feat: implement conditional request logging: final | not recorded |
| #7068 fix: copy a set-cookie array passed to reply.header instead of storing it: original | 5c081d4b7237f0eb2db9f1204dc6400e3aa1325e |
| #7068 fix: copy a set-cookie array passed to reply.header instead of storing it: final | 1ec227b52f0800a158d4ee8ba6386dc743d12856 |
| #6432 fix(types): require send() payload when Reply type is specified: original | c02c5f5696c8695184f355891106ec26139cb559 |
| #6432 fix(types): require send() payload when Reply type is specified: final | not recorded |
| #6392 fix(ts): Align routerOptions defaultRoute types with runtime: original | f18cda12d62a81f41d14b5c41cd674dd2abef817 |
| #6392 fix(ts): Align routerOptions defaultRoute types with runtime: final | 1d261026753e75a4bfb90e71d44f3792441c9a5b |
| 1c49974805e57a17f1616f422678317b1d35b73f feat: add support of onMaxParamLength (#6716) | 1c49974805e57a17f1616f422678317b1d35b73f |
| b8cb861f155edf559e618af818f6b8f486ceb090 refactor!: remove fstdep022 (#6908) | b8cb861f155edf559e618af818f6b8f486ceb090 |
| #7054 fix: resolve reply.mediaType from raw response headers: original | 19d5be0daf1c0daace758efe3ea788f924ca1224 |
| #7054 fix: resolve reply.mediaType from raw response headers: final | 66d502a33c7fb7bb0d1dfdf5b67c0a1cca8c93fd |
| #6420 fix: use JSON.stringify in onBadUrl for proper escaping: original | 79ab8e956482971a8cc0544ab9a846168b11998d |
| #6420 fix: use JSON.stringify in onBadUrl for proper escaping: final | fbfa087f0877405ef625390f9cbfd676c7f17ddf |
| #7001 fix: omit absent compileSerializationSchema metadata instead of passing null: original | c3051e5b60c0e0e95ac0638fae342e82099fe534 |
| #7001 fix: omit absent compileSerializationSchema metadata instead of passing null: final | 737cfffe51d493b48af48a4dddd9827997287fcf |
| #7056 perf: avoid resetting the level of request child loggers: original | 2e3ebc5f984e0744b0738faff207cbac1875c3b3 |
| #7056 perf: avoid resetting the level of request child loggers: final | 1311c79f6a987c9f8d543d7fbc9c3d7db5d73ced |
| #6975 fix(types): restore this context in route shorthand hooks: original | 09b4a17a12a67407a4131d48c26a0dc309c55ecf |
| #6975 fix(types): restore this context in route shorthand hooks: final | fa30717394e8c1a5d2ac2d9301e1709c68e3bcdc |
| #6901 fix(types): custom logger instance not assignable to FastifyInstance: original | 6ed472b6fe023cd0e6283badda231b84e45582d0 |
| #6901 fix(types): custom logger instance not assignable to FastifyInstance: final | 567d26dc427e22461b4588b2f88fdf372c66cd33 |
| #6963 types: restrict route lookup methods: original | dfd9dc0b9becb0cd2090da2a4d9f978fa5482857 |
| #6963 types: restrict route lookup methods: final | 8e94b6bf1ddfa88be6c19c7fefaefd6df08eab56 |
| #7039 perf: read the merged headers once in the trust proxy getters: original | 4a3e325483a06d5fb7773c6804407752a4507c1b |
| #7039 perf: read the merged headers once in the trust proxy getters: final | 1197ce9cfddd63631daddc804ec2d32962686d8a |
| d66ebd121c5a621ab0b03569fc75bd1cf829e52a fix: reject malformed URLs before custom 404 handlers: original | d66ebd121c5a621ab0b03569fc75bd1cf829e52a |
| d66ebd121c5a621ab0b03569fc75bd1cf829e52a fix: reject malformed URLs before custom 404 handlers: final | 4c5f8d892005651b416596a230abc2362affe3c0 |
| #6965 fix: callNotFound should run not-found preHandler regardless of registration order: original | 4176096a31f5b4c31512c36f578b08a596a72435 |
| #6965 fix: callNotFound should run not-found preHandler regardless of registration order: final | 5fa32c1224ae851ac2a71ed77c784379392525e2 |
| #6719 Fix prefix route options url: original | 6e95cb9f6de47deaf145138661c70a1eec34ec97 |
| #6719 Fix prefix route options url: final | 12ea468ae574b9e0119b994ba3f65a4b522b8306 |
| #6940 fix: run preClose hook exactly once per declaring instance: original | f5ef34443c5be0cfc7fbde44f84253ef5d0ec66e |
| #6940 fix: run preClose hook exactly once per declaring instance: final | 7da56626c328d2c3facf53f8bdc3f341a896cf66 |
| #6860 fix: remove raw response headers: original | e4ffc205328db294d550c5855d2573b33f5e9d62 |
| #6860 fix: remove raw response headers: final | 46ac72689acd961a2c247679f21a116805fd3d8c |
| #6846 fix: reset lastIndex before testing global/sticky content-type RegExp parsers: original | 16a74e7cb2d1abdc2feca9097f2936fe8b851a5c |
| #6846 fix: reset lastIndex before testing global/sticky content-type RegExp parsers: final | 531dcd69330d3d88a80366be566651e681a2f352 |
| #6892 fix: recognize constructor-assigned built-in properties as decorator dependencies: original | 27938ac777c15482a81881b29f86c82b025f7fae |
| #6892 fix: recognize constructor-assigned built-in properties as decorator dependencies: final | 401d7c0ef921192621a19a4df35b9384a7d01d37 |
| #6910 refactor!: remove Promise.withResolvers ponyfill: original | e5df35542ec46db614762884eb2fd7575f680021 |
| #6910 refactor!: remove Promise.withResolvers ponyfill: final | 334ad82623a6c33d59b8eab72d96e634f0a457f1 |
| #6889 fix: do not force close in-flight connections on 'idle': original | 9ba6d6016fa932118e6cb2a2f68617cab0824f12 |
| #6889 fix: do not force close in-flight connections on 'idle': final | d1d1ce1b1bd298a567041d1000c08cc9cbad3bdb |
| #6888 fix(types): allow explicit http2: false in server options: original | 0f54a40f63b399bfe06a3deeab832f8b5feb6345 |
| #6888 fix(types): allow explicit http2: false in server options: final | a8608a7a4fb914c27757165196b83a453826a27c |
| 1d1cf69d0aa85a36fdc20553d38cfee06ebc75c2 refactor(types)!: remove deprecated FastifyPlugin type (#6897) | 1d1cf69d0aa85a36fdc20553d38cfee06ebc75c2 |
| #6483 fix(validation): correctly update falsy values from validator: original | 325682c9e5abb4dce494770c7cdf27139934347d |
| #6483 fix(validation): correctly update falsy values from validator: final | 2de07b46f02ab1fca4c7369113a098a5899f4dfb |
| #6838 fix: normalize method in findRoute: original | 6682c4f9a76cbb60c372ba5cad9dd2fc6e2fdb51 |
| #6838 fix: normalize method in findRoute: final | 6f74b5f757571bb1b730045ef4d5a1011502f78e |
| #6810 fix: clear socket.\_meta on reply.hijack() when onTimeout is registered: original | 7f6d31980632eaa9c751dda48da8d12ff76ab411 |
| #6810 fix: clear socket.\_meta on reply.hijack() when onTimeout is registered: final | 268f910e5241b6605cffa1293fc3432eb8e630be |
| #6803 fix: avoid double slash when joining nested prefixes: original | 2f597a9297a3020a9f30bf5548a8442c28ddb1c1 |
| #6803 fix: avoid double slash when joining nested prefixes: final | d7f34048a1674fdae05b7b425cd9e3a0cde35f30 |
| #6714 fix: ignore duplicate trailer completions: original | 9026164f5a2e78db59ff8f98933279161a85a6e3 |
| #6714 fix: ignore duplicate trailer completions: final | 4f2e62da955442c9cd40869be525bb421c5b34df |
| #6657 fix: correct isCustomSerializerCompiler flag check: original | d76dbcd58bf6d82bba167cdc74a79d2f74dbcb97 |
| #6657 fix: correct isCustomSerializerCompiler flag check: final | 8a4336f22a66599f077057d5a4ba028ba55c9d0d |
| #6678 fix: error.code not present on some routing errors (#6674): original | d9659819fbbc391d054f1aa4b49ce969a13610dd |
| #6678 fix: error.code not present on some routing errors (#6674): final | 04b8e7a5396af05101cd49d7c5a06b0248a541e9 |
| #6669 fix: avoid duplicate closeIdleConnections call on native servers: original | c2ba18c17769dacce61472ec0397560b3b4eebde |
| #6669 fix: avoid duplicate closeIdleConnections call on native servers: final | 7a206de7d4a9c4df65ee9c815fe3ebd4bbaa1e51 |
| #6676 fix: prevent duplicate res.end in sendTrailer with sync callbacks: original | d33f017ffef3a9beec687b4d4b1777e2e1180afa |
| #6676 fix: prevent duplicate res.end in sendTrailer with sync callbacks: final | 30e1ca3f1eb08fe68fc5e5e176ad894fe624296d |
| 67f6c9b32cb3623d3c9470cc17ed830dd2f083d7 Merge commit from fork: original | 67f6c9b32cb3623d3c9470cc17ed830dd2f083d7 |
| 67f6c9b32cb3623d3c9470cc17ed830dd2f083d7 Merge commit from fork: final | 27cb6ca750bc6ebb4d156c2701cd130722f5d7f9 |
| #6528 fix: remove format placeholder from FST_ERR_CTP_INVALID_MEDIA_TYPE message: original | 1e0be1294e85734f1e6ac651f3ff664d389d7799 |
| #6528 fix: remove format placeholder from FST_ERR_CTP_INVALID_MEDIA_TYPE message: final | not recorded |
| #7273 feat!: move the ajv option to schemaController.validatorOptions: original | 89ec1068e1a4f4e8442c80456bc317a13c77daa2 |
| #7273 feat!: move the ajv option to schemaController.validatorOptions: final | not recorded |
| #7096 feat: add routerOptions.compile to use find-my-way compiler mode: original | fcba984c0a41d7cfacff5234e0594d3b561cb804 |
| #7096 feat: add routerOptions.compile to use find-my-way compiler mode: final | not recorded |
| #6716 feat: add support of onMaxParamLength: original | 1c49974805e57a17f1616f422678317b1d35b73f |
| #6716 feat: add support of onMaxParamLength: final | not recorded |
| #6437 fix: ajv options type validation: original | 1d5f8ae199edddea68f6df4c5d68b62279e6c59d |
| #6437 fix: ajv options type validation: final | not recorded |

</details>
