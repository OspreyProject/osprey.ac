// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import type {BrowserWindow} from './inline';

type TurnstileWindow = BrowserWindow & {
    onSuccess?: (token: string) => void;
    onExpired?: () => void;
    turnstile?: {reset: () => void};
};

// Runs the contact form: validation, Turnstile token handling, submission and email verification links.
// Inlined into contact.astro with inlineScript(), so it must stay self-contained.
export function initContact(window: BrowserWindow): void {
    const document = window.document;
    const turnstileWindow = window as TurnstileWindow;
    let captchaToken = '';

    turnstileWindow.onSuccess = function (token: string) {
        captchaToken = token;
        const captchaNote = document.getElementById('captcha-note');

        if (captchaNote) {
            captchaNote.hidden = true;
            captchaNote.textContent = '';
        }
    };

    turnstileWindow.onExpired = function () {
        captchaToken = '';
    };

    const submitEndpoint = 'https://api.osprey.ac/contact/submit';
    const verifyEndpoint = 'https://api.osprey.ac/contact/verify';

    const form = document.getElementById('contact-form') as HTMLFormElement;
    const category = document.getElementById('category') as HTMLSelectElement;
    const nameInput = document.getElementById('name') as HTMLInputElement;
    const emailInput = document.getElementById('email') as HTMLInputElement;
    const companyMark = document.getElementById('company-mark') as HTMLElement;
    const companyInput = document.getElementById('company') as HTMLInputElement;
    const messageInput = document.getElementById('message') as HTMLTextAreaElement;
    const errorEl = document.getElementById('contact-error') as HTMLElement;
    const captchaNote = document.getElementById('captcha-note') as HTMLElement;
    const button = document.getElementById('contact-button') as HTMLButtonElement;
    const done = document.getElementById('contact-done') as HTMLElement;
    const doneTitle = document.getElementById('done-title') as HTMLElement;
    const doneText = document.getElementById('done-text') as HTMLElement;

    let sending = false;
    let companyRequired = false;

    function markInvalid(el: HTMLElement, invalid: boolean): void {
        el.classList.toggle('invalid', invalid);
    }

    function clearInvalid(): void {
        [category, nameInput, emailInput, companyInput, messageInput].forEach(function (el) {
            markInvalid(el, false);
        });
    }

    function showError(message: string): void {
        errorEl.textContent = message;
        errorEl.hidden = false;
    }

    function clearError(): void {
        errorEl.hidden = true;
        errorEl.textContent = '';
    }

    function showDone(title: string, text: string): void {
        form.hidden = true;
        doneTitle.textContent = title;
        doneText.textContent = text;
        done.hidden = false;
    }

    function updateCategory(): void {
        const option = category.options[category.selectedIndex];
        const companyName = option ? option.getAttribute('data-company') || '' : '';

        companyRequired = !!companyName;
        companyMark.textContent = companyRequired ? '*' : '(optional)';
        companyMark.className = companyRequired ? 'req' : 'opt';
        companyMark.setAttribute('aria-hidden', companyRequired ? 'true' : 'false');
        companyInput.required = companyRequired;
        markInvalid(companyInput, false);
    }

    category.addEventListener('change', function () {
        clearError();
        markInvalid(category, false);
        updateCategory();
    });

    [nameInput, emailInput, companyInput, messageInput].forEach(function (el) {
        el.addEventListener('input', function () {
            markInvalid(el, false);
        });
    });

    updateCategory();

    function validEmail(value: string): boolean {
        // Deliberately permissive (plus-addressing, apostrophes, etc.); the emailed confirmation link is the real check
        return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/.test(value);
    }

    function errorMessage(err: unknown, fallback: string): string {
        return err && (err as Error).message ? (err as Error).message : fallback;
    }

    form.addEventListener('submit', async function (event) {
        event.preventDefault();

        if (sending) {
            return;
        }

        const payload = {
            category: category.value,
            name: nameInput.value.trim(),
            email: emailInput.value.trim(),
            company: companyInput.value.trim(),
            message: messageInput.value.trim(),
            token: captchaToken,
        };

        clearInvalid();

        let missing = false;

        if (!payload.category) {
            markInvalid(category, true);
            missing = true;
        }

        if (!payload.name) {
            markInvalid(nameInput, true);
            missing = true;
        }

        let badEmail = false;

        if (!validEmail(payload.email)) {
            markInvalid(emailInput, true);
            missing = true;
            badEmail = !!payload.email;
        }

        if (companyRequired && !payload.company) {
            markInvalid(companyInput, true);
            missing = true;
        }

        if (payload.message.length < 10) {
            markInvalid(messageInput, true);
            missing = true;
        }

        if (missing) {
            showError(badEmail
                ? 'Please enter a valid email address.'
                : 'Please fill out all required fields.');
            return;
        }

        if (!captchaToken) {
            captchaNote.textContent = 'Please wait a moment before sending your message.';
            captchaNote.hidden = false;
            return;
        }

        clearError();
        sending = true;
        button.disabled = true;
        button.textContent = 'Sending';

        try {
            const response = await window.fetch(submitEndpoint, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(payload),
            });

            let data = null;

            try {
                data = await response.json();
            } catch {
                data = null;
            }

            if (!response.ok) {
                throw new Error(data && data.error
                    || 'Your message could not be sent right now. Please try again later or email support@osprey.ac.');
            }

            showDone('Check your inbox',
                'We sent a confirmation link to ' + payload.email
                + '. Open it within 24 hours to deliver your message. If it is not there, check your spam folder.');
        } catch (err) {
            showError(errorMessage(err, 'Your message could not be sent.'));
        } finally {
            sending = false;
            button.disabled = false;
            button.textContent = 'Send message';
            captchaToken = '';

            if (turnstileWindow.turnstile) {
                turnstileWindow.turnstile.reset();
            }
        }
    });

    async function verify(token: string): Promise<void> {
        form.hidden = true;
        showDone('Confirming', 'One moment while we confirm your email address.');

        try {
            const response = await window.fetch(verifyEndpoint, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({token: token}),
            });

            let data = null;

            try {
                data = await response.json();
            } catch {
                data = null;
            }

            if (!response.ok) {
                throw new Error(data && data.error
                    || 'This verification link could not be confirmed.');
            }

            showDone('Message delivered',
                'Thanks, your email address is confirmed and your message has been sent to our team.'
                + ' We will reply to you by email.');
        } catch (err) {
            done.hidden = true;
            form.hidden = false;
            showError(errorMessage(err, 'This verification link could not be confirmed.'));
        }

        if (window.history && window.history.replaceState) {
            window.history.replaceState(null, '', '/contact/');
        }
    }

    const params = new window.URLSearchParams(window.location.search);
    const verifyToken = params.get('verify');

    if (verifyToken && /^[A-Za-z0-9_-]{40,64}$/.test(verifyToken)) {
        verify(verifyToken);
    }
}
