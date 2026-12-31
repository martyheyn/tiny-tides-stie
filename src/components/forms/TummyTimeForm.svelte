<script lang="ts">
  import { onMount } from "svelte"
  import { slide } from "svelte/transition"
  import { availableDates, findPaidDates, TUMMY_TIME_DRAFT_KEY } from "../../lib/tummyTimeSchedule"
  let { onResult }: { onResult: (res: 'success' | 'error') => void } = $props();

  type GoogleAutoompleteSuggestion = {
    placePrediction: {
      placeId: string,
      text: {
        text: string
      }
    }
  }

  
  let error: string = $state('');
  let isSubmitting = $state(false);
  let spots: Record<string, { taken: number; capacity: number }> = $state({});
  let responseMessage: { success: boolean; error?: string; full?: boolean; checkoutUrl?: string } = {
    success: false,
  };

  let parentName = $state("");
  let phone = $state("");
  let email = $state("");
  let childName = $state("");
  let birthDate = $state("");
  let datesAttending: string[] = $state([]);
  let hearAboutUs = $state("");
  let hearAboutUsOther = $state("");
  let locationQuery = $state("");
  let location = $state("");
  let areaOfConcern = $state("");
  let consentToPic = $state(false);

  let suggestions: GoogleAutoompleteSuggestion[] = $state([]);
  let debounceTimeout: number;

  const resetForm = () => {
    parentName = "";
    phone = "";
    email = "";
    childName = "";
    birthDate = "";
    datesAttending = []
    hearAboutUs = "";
    hearAboutUsOther = "";
    location = "";
    areaOfConcern = "";
    consentToPic = false;
  };

  // Without counts the form still works; the server enforces the limit.
  async function loadSpots() {
    try {
      const res = await fetch("/api/tummy-time");
      if (res.ok) spots = (await res.json()).spots;
    } catch (err) {
      console.error('Error loading Tummy Time spots', err);
    }
  }

  const isFull = (value: string) =>
    spots[value] !== undefined && spots[value].taken >= spots[value].capacity;

  // Keeps the answers so they aren't lost if the parent backs out of Stripe.
  function saveDraft() {
    try {
      sessionStorage.setItem(TUMMY_TIME_DRAFT_KEY, JSON.stringify({
        parentName, phone, email, childName, birthDate, datesAttending,
        hearAboutUs, hearAboutUsOther, location, areaOfConcern, consentToPic,
      }));
    } catch {
      // Storage unavailable -> they'd retype the form
    }
  }

  function restoreDraft() {
    try {
      const saved = sessionStorage.getItem(TUMMY_TIME_DRAFT_KEY);
      if (!saved) return;
      sessionStorage.removeItem(TUMMY_TIME_DRAFT_KEY);
      const draft = JSON.parse(saved);
      parentName = draft.parentName;
      phone = draft.phone;
      email = draft.email;
      childName = draft.childName;
      birthDate = draft.birthDate;
      datesAttending = draft.datesAttending;
      hearAboutUs = draft.hearAboutUs;
      hearAboutUsOther = draft.hearAboutUsOther;
      location = draft.location;
      locationQuery = draft.location;
      areaOfConcern = draft.areaOfConcern;
      consentToPic = draft.consentToPic;
    } catch {
      // Storage unavailable or unreadable -> start with an empty form
    }
  }

  onMount(() => {
    restoreDraft();
    loadSpots();

    // The browser's back button can bring this page back exactly as it was
    // left, still showing "Redirecting".
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      isSubmitting = false;
      loadSpots();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    isSubmitting = true;
    let redirecting = false;
    try {
      const formData = new FormData(e.currentTarget as HTMLFormElement);
      const res = await fetch("/api/tummy-time", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      responseMessage = data;

      // Keep the form open so they can pick another date
      if (responseMessage.full) {
        error = responseMessage.error ?? '';
        const fullDates = findPaidDates(datesAttending).map(d => d.value);
        datesAttending = datesAttending.filter(d => !fullDates.includes(d));
        await loadSpots();
        return;
      }

      // Paid date: the sign-up is submitted once Stripe confirms the payment
      if (responseMessage.checkoutUrl) {
        saveDraft();
        redirecting = true;
        window.location.href = responseMessage.checkoutUrl;
        return;
      }

      if(!responseMessage.success) {
        error = 'There was an error trying to submit. Please try again at a later time'
        onResult('error');
      }

      if(responseMessage.success) {
        resetForm();
        // notification that they submitted the form
        onResult('success');
      }
    } finally {
      // Stay disabled while the browser leaves for Stripe
      isSubmitting = redirecting;
    }
  }

  let monthAhead = new Date(new Date().setMonth(new Date().getMonth() + 1)).toISOString().split("T")[0]

  // google autocomplete stuff
  function handleInput() {
    clearTimeout(debounceTimeout);
    location = locationQuery

    debounceTimeout = window.setTimeout(async () => {
      if (locationQuery.length < 1) {
        suggestions = [];
        return;
      }

      const res = await fetch(
        `/api/places-autocomplete?input=${encodeURIComponent(locationQuery)}`
      );

      const data = await res.json();

      suggestions = data.suggestions ?? [];
    }, 300);
  }

  function selectSuggestion(suggestion: GoogleAutoompleteSuggestion) {
    location = suggestion.placePrediction.text.text
    locationQuery = location;
    suggestions = [];
  }

  let eventLocations = $derived(
    [...new Set(
      availableDates
        .filter(d => datesAttending.includes(d.value))
        .map(d => d.location)
    )]
  );

  let paidDate = $derived(findPaidDates(datesAttending)[0]);

  function toggleDate(date: { label: string, value: string }) {
    if (datesAttending.includes(date.value)) {
      datesAttending = datesAttending.filter(d => d !== date.value)
    } else {
      datesAttending = [...datesAttending, date.value]
    }
  }

</script>


<div
  class={`w-full flex flex-col items-center justify-center h-full gap-y-4 rounded-lg`}
>
  <div class="w-full">
    <form onsubmit={submit} class="flex flex-col gap-3">
      {#if error}
        <p transition:slide={{ duration: 200 }} class="text-xs text-red-400">{error}</p>
      {/if}


      <div class="flex flex-col sm:flex-row gap-4">
        <label for="parentName" class="block text-sm font-semibold text-gray-800 flex-1"
          ><span class="pl-[2px">Parent Name <span class="text-red-400">*</span></span>
          <input
            required
            id="parentName"
            name="parentName"
            type="text"
            placeholder="Jane Doe"
            bind:value={parentName}
            class="mt-0.5 py-2 text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 w-full rounded-md transition duration-150 ease-in-out"
          />
        </label>

        <label for="phone" class="block text-sm font-semibold text-gray-800 flex-1"
          ><span class="pl-0.5">Phone <span class="text-red-400">*</span></span>
          <input
            required
            id="phone"
            name="phone"
            type="tel"
            bind:value={phone}
            placeholder="(410) 555-5555"
            class="mt-0.5 py-2 text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 w-full rounded-md transition duration-150 ease-in-out"
          />
        </label>
      </div>

      <div class="flex flex-col sm:flex-row md:flex-col lg:flex-row gap-4">
        <label for="childName" class="block text-sm font-semibold text-gray-800 flex-1"
          ><span class="pl-[2px">Child(s) Name <span class="text-red-400">*</span></span>
          <input
            required
            id="childName"
            name="childName"
            type="text"
            placeholder="Child(s) Name"
            bind:value={childName}
            class="mt-0.5 py-2 text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 w-full rounded-md transition duration-150 ease-in-out"
          />
        </label>


        <label for="birthDate" class="block text-sm font-semibold text-gray-800 flex-1"
          ><span class="pl-0.5">Child's Date of Birth <span class="text-red-400">*</span></span>
          <input
            required
            id="birthDate"
            name="birthDate"
            type="date"
            min="2018-01-01"
            max={monthAhead}
            bind:value={birthDate}
            class={`mt-0.5 py-2 text-black bg-[#fcfeff]! px-2 border focus:outline-none focus:border-blue-300
             w-full rounded-md transition duration-150 ease-in-out ${birthDate ? '' : 'text-gray-400'}`}
          />
        </label>
      </div>

      <div class="flex flex-col sm:flex-row md:flex-col lg:flex-row gap-4">
        <label for="email" class="block text-sm font-semibold text-gray-800 flex-1"
          ><span class="pl-0.5">Email <span class="text-red-400">*</span></span>
          <input
            required
            id="email"
            name="email"
            type="email"
            placeholder="janedoe@gmail.com"
            bind:value={email}
            class="mt-0.5 py-2 text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 w-full rounded-md transition duration-150 ease-in-out"
          />
        </label>

        <label for="hearAboutUs" class="block text-sm font-semibold text-gray-800 flex-1"
          ><span class="pl-0.5">How did you hear about us? <span class="text-red-400">*</span></span>
          <select
            required
            id="hearAboutUs"
            name="hearAboutUs"
            bind:value={hearAboutUs}
            class="mt-0.5 py-2 text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 w-full rounded-md transition duration-150 ease-in-out"
          >
            <option value="facebook">Facebook</option>
            <option value="instagram">Instagram</option>
            <option value="google">Google</option>
            <option value="friend-family">Friend or Family</option>
            <option value="tummy-time">Tummy Time!</option>
            <option value="flyer">Flyer</option>
            <option value="referral">Referral</option>
            <option value="other">Other</option>
          </select>
        </label>
      </div>

      {#if hearAboutUs === 'other'}
        <div transition:slide={{ duration: 200 }}>
          <label for="hearAboutUsOther" class="block text-sm font-semibold text-gray-800"
            >
            <input
              required={hearAboutUs === 'other'}
              id="hearAboutUsOther"
              name="hearAboutUsOther"
              type="text"
              placeholder="How did you hear about us? (Other)"
              bind:value={hearAboutUsOther}
              class="mt-0.5 py-2 text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 w-full rounded-md transition duration-150 ease-in-out"
            />
          </label>
        </div>
      {/if}


      <div class="relative">
        <label class="block text-sm font-semibold text-gray-800">
          <span class="pl-0.5">Where do you live? <span class="text-red-400">*</span></span>

          <input
            required
            type="text"
            placeholder="City or address"
            bind:value={locationQuery}
            oninput={handleInput}
            class="mt-0.5 py-2 text-black bg-[#fcfeff]! indent-2 border focus:outline-none focus:border-blue-300 w-full rounded-md transition duration-150 ease-in-out"
          />

          <input type="hidden" name="location" value={location} />

          {#if suggestions.length}
            <ul class="absolute top-14 mt-1 border rounded-md bg-white shadow-lg max-h-60 overflow-auto">
              {#each suggestions as suggestion}
                <button class="w-full" onclick={() => selectSuggestion(suggestion)}>
                  <li class="px-3 py-2 hover:bg-blue-50 cursor-pointer text-sm text-left">
                    {suggestion.placePrediction.text.text}
                  </li>
                </button>
              {/each}
            </ul>
          {/if}
        </label>

      </div>

      <div>
        <label for="datesAttending" class="block text-sm font-semibold text-gray-800">
          <span class="pl-0.5">Which dates are you planning to attend? <span class="text-red-400">*</span></span>
        </label>
        <input type="hidden" name="datesAttending" value={datesAttending.join(', ')} />
        <input type="hidden" name="eventLocations" value={eventLocations.join(', ')} />
        <div class="pl-1 py-2 flex flex-col gap-y-2">
          {#each availableDates as date}
          {@const full = isFull(date.value) && !datesAttending.includes(date.value)}
          <label class={`flex items-center gap-x-2 text-sm ${full ? 'text-gray-400 cursor-not-allowed' : 'text-gray-700 cursor-pointer'}`}>
            <input
              type="checkbox"
              disabled={full}
              checked={datesAttending.includes(date.value)}
              onchange={() => toggleDate(date)}
              class="accent-[#85c0c0] w-4 h-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
            />
            <span>
              {date.label}
              {#if spots[date.value]}
                <span class="block text-xs font-semibold">
                  {spots[date.value].taken} of {spots[date.value].capacity} spots taken{#if isFull(date.value)}&nbsp;– At capacity{/if}
                </span>
              {/if}
            </span>
          </label>
        {/each}
        </div>
      </div>

      <div>        
        <label for="areaOfConcern" class="block text-sm font-semibold text-gray-800"
          ><span class="pl-0.5">Areas Of Concern</span>
          <textarea
            rows="5"
            id="areaOfConcern"
            name="areaOfConcern"
            placeholder="Leave a short description of what you need help with."
            bind:value={areaOfConcern}
            class="mt-0.5 py-2 text-black px-2 bg-[#fcfeff]! border focus:outline-none focus:border-blue-300 w-full rounded-md transition duration-150 ease-in-out"
          ></textarea>
        </label>
      </div>

      <div class="flex flex-col gap-y-4">
        <p class="text-sm text-gray-600">Do you consent to photos/videos of you and your child being taken during the tummy time group and give Tiny Tides Therapy
           permission to use them for educational materials, social media promotion, and community awareness?</p>
        <label for="consentToPic" class="text-sm font-semibold text-gray-800 flex gap-x-2 items-center"
          ><span class="pl-0.5">Consent to Pictures</span>
          <input
            id="consentToPic"
            name="consentToPic"
            type="checkbox"
            bind:checked={consentToPic}
          />
        </label>
      </div>


      <div class="flex flex-col justify-center sm:justify-end items-end gap-3">
        {#if paidDate}
          <p class="text-xs text-red-400 font-bold my-1 bg-amber-50/15">To finish sign up you must pay the ${paidDate.paid.priceCents / 100} fee for the January 30th tummy time you checked. You will be directed to Stripe's secure page to finish signing up.</p>
        {/if}
        <button
          class="shrink-0 bg-[#85c0c0] hover:bg-[#639696] disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer px-6 py-2 transition-all duration-300 ease-in-out rounded-md text-white flex items-center gap-x-2"
          type="submit"
          disabled={isSubmitting}
          >{#if isSubmitting}<span class="spinner"></span>{/if}{paidDate ? 'Continue to Payment' : 'Submit'}</button
        >
      </div>
    </form>
  </div>
</div>

<style>
.spinner {
  display: inline-block;
  width: 1rem;
  height: 1rem;
  border: 2px solid rgba(255, 255, 255, 0.5);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

input:-webkit-autofill {
  box-shadow: 0 0 0px 1000px #fcfeff inset !important; /* Matches your background color */
  -webkit-text-fill-color: black !important; /* Ensures text color matches */
  transition: background-color 500ms ease-in-out, color 500ms ease-in-out;
}
</style>
