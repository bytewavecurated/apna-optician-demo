/*
 * jest bootstrap: CRA's jsdom lacks Web Encoder globals that react-router v7's
 * history layer needs, and the component tests below rely on jest-dom matchers.
 */
import { TextEncoder, TextDecoder } from 'util';

if (typeof globalThis.TextEncoder === 'undefined') globalThis.TextEncoder = TextEncoder;
if (typeof globalThis.TextDecoder === 'undefined') globalThis.TextDecoder = TextDecoder;
import '@testing-library/jest-dom';
