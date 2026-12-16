import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  signInWithPhoneNumber,
  RecaptchaVerifier,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  doc,
  updateDoc,
  onSnapshot,
  query,
  where
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyChjEujgu9uNTJ2WNs72k9MYuz8KXRGgVk",
  authDomain: "railswap-mvp.firebaseapp.com",
  projectId: "railswap-mvp",
  storageBucket: "railswap-mvp.firebasestorage.app",
  messagingSenderId: "147997848317",
  appId: "1:147997848317:web:eed2a55ff92fbe17c50494",
  measurementId: "G-TJLQ302PGR"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const listingsCol = collection(db, "listings");
const requestsCol = collection(db, "requests");

const state = {
  user: null,
  authMode: "login",     // "login" | "register"
  authChannel: "email",  // "email" | "phone"
  confirmationResult: null,
  verifiedPnr: null,
  listings: [],
  requests: [],
  dismissedOutcomeIds: new Set()
};

let unsubListings = null;
let unsubRequests = null;
let recaptchaVerifier = null;

const dateInput = document.getElementById("journeyDate");
if (dateInput && !dateInput.value) {
  dateInput.value = new Date().toISOString().split("T")[0];
}

// --- STEP 1: AUTH UI CONTROLS ---
const modeLoginBtn = document.getElementById("modeLoginBtn");
const modeRegisterBtn = document.getElementById("modeRegisterBtn");
const channelEmailBtn = document.getElementById("channelEmailBtn");
const channelPhoneBtn = document.getElementById("channelPhoneBtn");
const emailAuthForm = document.getElementById("emailAuthForm");
const phoneAuthForm = document.getElementById("phoneAuthForm");
const regNameWrap = document.getElementById("regNameWrap");
const phoneRegNameWrap = document.getElementById("phoneRegNameWrap");
const emailSubmitBtn = document.getElementById("emailSubmitBtn");
const authStatusMsg = document.getElementById("authStatusMsg");

function syncAuthUi() {
  const isReg = state.authMode === "register";
  const isEmail = state.authChannel === "email";

  modeLoginBtn.className = !isReg ? "btn btn-primary" : "btn btn-secondary";
  modeRegisterBtn.className = isReg ? "btn btn-primary" : "btn btn-secondary";

  channelEmailBtn.className = isEmail ? "btn btn-primary" : "btn btn-secondary";
  channelPhoneBtn.className = !isEmail ? "btn btn-primary" : "btn btn-secondary";

  regNameWrap.style.display = isReg ? "flex" : "none";
  phoneRegNameWrap.style.display = isReg ? "flex" : "none";

  emailSubmitBtn.textContent = isReg ? "Register & Send Verification" : "Log In with Email";
  emailAuthForm.style.display = isEmail ? "grid" : "none";
  phoneAuthForm.style.display = !isEmail ? "grid" : "none";
  authStatusMsg.textContent = "";

  if (!isEmail) {
    setupRecaptchaOnce();
  }
}

function setupRecaptchaOnce() {
  if (recaptchaVerifier) return;
  try {
    recaptchaVerifier = new RecaptchaVerifier(auth, "recaptcha-container", {
      size: "normal"
    });
    recaptchaVerifier.render();
  } catch (err) {
    console.warn("reCAPTCHA init note:", err);
  }
}

modeLoginBtn.addEventListener("click", () => {
  state.authMode = "login";
  syncAuthUi();
});

modeRegisterBtn.addEventListener("click", () => {
  state.authMode = "register";
  syncAuthUi();
});

channelEmailBtn.addEventListener("click", () => {
  state.authChannel = "email";
  syncAuthUi();
});

channelPhoneBtn.addEventListener("click", () => {
  state.authChannel = "phone";
  syncAuthUi();
});

emailAuthForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  const fullName = document.getElementById("regName").value.trim();

  try {
    if (state.authMode === "register") {
      if (!fullName) {
        authStatusMsg.textContent = "Please enter your full name.";
        return;
      }
      authStatusMsg.textContent = "Creating account and sending verification email...";
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: fullName });
      await sendEmailVerification(cred.user);
      state.user = { ...cred.user, displayName: fullName };
      authStatusMsg.textContent = "Verification email sent. Check your inbox and verify if required.";
      renderFlowVisibility();
    } else {
      authStatusMsg.textContent = "Signing in...";
      await signInWithEmailAndPassword(auth, email, password);
    }
    emailAuthForm.reset();
  } catch (err) {
    authStatusMsg.textContent = formatAuthError(err.code);
  }
});

phoneAuthForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const rawPhone = document.getElementById("authPhone").value.trim();
  const fullName = document.getElementById("phoneRegName").value.trim();

  if (!/^\+[1-9][0-9]{7,14}$/.test(rawPhone)) {
    alert("Enter a valid phone number in international format, e.g., +919876543210.");
    return;
  }
  if (state.authMode === "register" && !fullName) {
    alert("Please enter your full name to register.");
    return;
  }

  try {
    authStatusMsg.textContent = "Sending OTP via SMS...";
    setupRecaptchaOnce();
    const result = await signInWithPhoneNumber(auth, rawPhone, recaptchaVerifier);
    state.confirmationResult = result;
    if (fullName) {
      sessionStorage.setItem("pendingDisplayName", fullName);
    }
    document.getElementById("otpVerifyBox").style.display = "grid";
    authStatusMsg.textContent = "OTP sent. Enter the 6-digit code below.";
  } catch (err) {
    console.error("Phone OTP error:", err);
    authStatusMsg.textContent = "Could not send OTP. Check phone format, Firebase Phone Auth settings, and reCAPTCHA.";
  }
});

document.getElementById("verifyOtpBtn").addEventListener("click", async () => {
  const code = document.getElementById("otpCodeInput").value.trim();
  if (!/^[0-9]{6}$/.test(code) || !state.confirmationResult) {
    alert("Enter the 6-digit OTP code first.");
    return;
  }

  try {
    authStatusMsg.textContent = "Verifying OTP...";
    const cred = await state.confirmationResult.confirm(code);
    const pendingName = sessionStorage.getItem("pendingDisplayName");
    if (pendingName && !cred.user.displayName) {
      await updateProfile(cred.user, { displayName: pendingName });
      sessionStorage.removeItem("pendingDisplayName");
    }
    document.getElementById("otpCodeInput").value = "";
    document.getElementById("otpVerifyBox").style.display = "none";
  } catch (err) {
    console.error("OTP verify error:", err);
    alert("Invalid or expired OTP. Please try again.");
  }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
  state.verifiedPnr = null;
  await signOut(auth);
});

onAuthStateChanged(auth, (user) => {
  cleanupListeners();
  state.user = user;
  state.listings = [];
  state.requests = [];

  if (!user) {
    state.verifiedPnr = null;
  } else {
    attachListeners(user.uid);
  }

  renderFlowVisibility();
});

function cleanupListeners() {
  if (unsubListings) unsubListings();
  if (unsubRequests) unsubRequests();
  unsubListings = null;
  unsubRequests = null;
}

function attachListeners(uid) {
  unsubListings = onSnapshot(listingsCol, (snap) => {
    state.listings = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const myOpen = getMyOpenListing();
    if (myOpen?.pnr && !state.verifiedPnr) {
      state.verifiedPnr = myOpen.pnr;
    }
    const filterTrain = document.getElementById("filterTrain");
    if (myOpen && filterTrain && !filterTrain.value) {
      filterTrain.value = myOpen.trainNumber;
    }
    renderFlowVisibility();
    renderMatches();
    renderRequests();
  });

  const sentQ = query(requestsCol, where("requesterUserId", "==", uid));
  const recvQ = query(requestsCol, where("targetUserId", "==", uid));
  let sentDocs = [];
  let recvDocs = [];

  const mergeReq = () => {
    const map = new Map();
    [...sentDocs, ...recvDocs].forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
    state.requests = Array.from(map.values());
    renderOutcomeBanners();
    renderRequests();
    renderMatches();
  };

  const u1 = onSnapshot(sentQ, (s) => {
    sentDocs = s.docs;
    mergeReq();
  });
  const u2 = onSnapshot(recvQ, (s) => {
    recvDocs = s.docs;
    mergeReq();
  });
  unsubRequests = () => {
    u1();
    u2();
  };
}

function renderFlowVisibility() {
  const badge = document.getElementById("currentUserBadge");
  const logoutBtn = document.getElementById("logoutBtn");
  const authCard = document.getElementById("authCard");
  const pnrCard = document.getElementById("pnrGateCard");
  const workspace = document.getElementById("swapWorkspace");
  const activePnrBadge = document.getElementById("activePnrBadge");

  if (!state.user) {
    badge.textContent = "Sign in required";
    logoutBtn.style.display = "none";
    authCard.style.display = "block";
    pnrCard.style.display = "none";
    workspace.style.display = "none";
    renderMyActiveListing();
    return;
  }

  badge.textContent = state.user.displayName || state.user.email || state.user.phoneNumber || "Passenger";
  logoutBtn.style.display = "inline-block";
  authCard.style.display = "none";

  if (!state.verifiedPnr) {
    pnrCard.style.display = "block";
    workspace.style.display = "none";
  } else {
    pnrCard.style.display = "none";
    workspace.style.display = "grid";
    activePnrBadge.textContent = `Verified PNR: ${maskPnr(state.verifiedPnr)}`;
  }

  renderMyActiveListing();
}

function renderMyActiveListing() {
  const card = document.getElementById("myActiveListingCard");
  const summary = document.getElementById("myActiveListingSummary");
  const workspace = document.getElementById("swapWorkspace");
  if (!card || !summary || !workspace) return;

  const myOpen = getMyOpenListing();
  if (!state.user || !myOpen || workspace.style.display === "none") {
    card.style.display = "none";
    summary.innerHTML = "";
    return;
  }

  card.style.display = "block";
  summary.innerHTML = `
    <div>
      <strong>${escapeHtml(myOpen.name)}</strong> — Train ${escapeHtml(myOpen.trainNumber)} (${escapeHtml(myOpen.journeyDate)})
      <span class="badges">
        <span class="badge badge-other-coach">${escapeHtml(maskPnr(myOpen.pnr))}</span>
        <span class="badge badge-coach">OPEN</span>
      </span>
      <div class="item-meta">
        Current Seat: <strong>${escapeHtml(myOpen.coach)}-${myOpen.berthNo} (${escapeHtml(myOpen.currentBerthType)})</strong> |
        Desired Berth: <strong>${escapeHtml(myOpen.desiredBerthType)}</strong>
      </div>
    </div>
  `;
}

async function cancelMyListing() {
  const myOpen = getMyOpenListing();
  if (!state.user || !myOpen || myOpen.ownerId !== state.user.uid) return;

  const confirmed = confirm("Cancel your open seat listing? Any pending requests for this seat will also be cancelled.");
  if (!confirmed) return;

  try {
    await updateDoc(doc(db, "listings", myOpen.id), {
      status: "CANCELLED",
      cancelledAt: Date.now()
    });

    const relatedPending = state.requests.filter(
      (r) =>
        r.status === "PENDING" &&
        (r.requesterListingId === myOpen.id || r.targetListingId === myOpen.id)
    );
    await Promise.all(
      relatedPending.map((r) =>
        updateDoc(doc(db, "requests", r.id), {
          status: "CANCELLED",
          resolvedAt: Date.now()
        })
      )
    );

    state.verifiedPnr = null;
    document.getElementById("gatePnrInput").value = "";
    renderFlowVisibility();
    renderMatches();
    renderRequests();
  } catch (err) {
    console.error("Cancel listing error:", err);
    alert("Unable to cancel your listing right now.");
  }
}

document.getElementById("cancelMyListingBtn")?.addEventListener("click", cancelMyListing);

// --- STEP 2: STRICT PNR POPUP GATE ---
function validatePnrFreeGate(pnrRaw) {
  const pnr = String(pnrRaw || "").trim();

  if (!/^[0-9]{10}$/.test(pnr)) {
    return { valid: false, reason: "PNR must be a 10-digit number." };
  }

  if (/^(\d)\1{9}$/.test(pnr)) {
    return { valid: false, reason: "Repeated-digit PNR is not valid." };
  }

  const duplicate = state.listings.some(
    (l) => l.pnr === pnr && (l.status === "OPEN" || l.status === "MATCHED")
  );
  if (duplicate) {
    return { valid: false, reason: "This PNR is already registered on an active/matched seat." };
  }

  return { valid: true, pnr };
}

document.getElementById("pnrGateForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const raw = document.getElementById("gatePnrInput").value;
  const check = validatePnrFreeGate(raw);

  if (!check.valid) {
    alert("Invalid PNR, please put valid PNR");
    document.getElementById("pnrGateMsg").textContent = check.reason;
    return;
  }

  state.verifiedPnr = check.pnr;
  document.getElementById("pnrGateMsg").textContent = "";
  renderFlowVisibility();
  renderMatches();
  renderRequests();
});

document.getElementById("changePnrBtn").addEventListener("click", () => {
  if (getMyOpenListing()) {
    alert("Cancel your active seat listing first if you want to enter a different PNR.");
    return;
  }
  state.verifiedPnr = null;
  document.getElementById("gatePnrInput").value = "";
  renderFlowVisibility();
});

// --- STEP 3: POST TRAIN NUMBER & SEAT DETAILS ---
function getMyOpenListing() {
  if (!state.user) return null;
  return state.listings.find((l) => l.ownerId === state.user.uid && l.status === "OPEN") || null;
}

document.getElementById("listingForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.user) return;

  const check = validatePnrFreeGate(state.verifiedPnr);
  if (!check.valid) {
    alert("Invalid PNR, please put valid PNR");
    state.verifiedPnr = null;
    renderFlowVisibility();
    return;
  }

  if (getMyOpenListing()) {
    alert("You already have an open seat listing on this journey.");
    return;
  }

  const chosenDate = document.getElementById("journeyDate").value;
  const todayStr = new Date().toISOString().split("T")[0];
  if (!chosenDate || chosenDate < todayStr) {
    alert("Select a valid today or upcoming journey date.");
    return;
  }

  const displayName =
    state.user.displayName ||
    (state.user.email ? state.user.email.split("@")[0] : "") ||
    state.user.phoneNumber ||
    "Passenger";

  const listing = {
    ownerId: state.user.uid,
    name: displayName,
    pnr: check.pnr,
    trainNumber: document.getElementById("trainNumber").value.trim(),
    journeyDate: chosenDate,
    coach: document.getElementById("coachCode").value.trim().toUpperCase(),
    berthNo: Number(document.getElementById("berthNumber").value),
    currentBerthType: document.getElementById("currentBerthType").value,
    desiredBerthType: document.getElementById("desiredBerthType").value,
    note: document.getElementById("passengerNote").value.trim(),
    status: "OPEN",
    createdAt: Date.now()
  };

  try {
    await addDoc(listingsCol, listing);
    document.getElementById("filterTrain").value = listing.trainNumber;
    renderMatches();
  } catch (err) {
    console.error("Listing error:", err);
    alert("Unable to publish seat right now.");
  }
});

// --- STEPS 4 & 5: FILTER BY TRAIN & SELECT PASSENGER ---
document.getElementById("filterTrain").addEventListener("input", renderMatches);
document.getElementById("mutualOnlyCheck").addEventListener("change", renderMatches);
document.getElementById("resetFilterBtn").addEventListener("click", () => {
  const myOpen = getMyOpenListing();
  document.getElementById("filterTrain").value = myOpen ? myOpen.trainNumber : "";
  document.getElementById("mutualOnlyCheck").checked = false;
  renderMatches();
});

function isMutualMatch(me, other) {
  if (!me || !other) return false;
  if (me.trainNumber !== other.trainNumber || me.journeyDate !== other.journeyDate) return false;
  const meOk = me.desiredBerthType === "Any" || me.desiredBerthType === other.currentBerthType;
  const otherOk = other.desiredBerthType === "Any" || other.desiredBerthType === me.currentBerthType;
  return meOk && otherOk;
}

function renderMatches() {
  const container = document.getElementById("matchesList");
  if (!state.user || !container) return;

  const myListing = getMyOpenListing();
  const trainFilter = document.getElementById("filterTrain").value.trim();
  const mutualOnly = document.getElementById("mutualOnlyCheck").checked;

  const candidates = state.listings.filter((item) => {
    if (item.status !== "OPEN") return false;
    if (item.ownerId === state.user.uid) return false;
    if (trainFilter && item.trainNumber !== trainFilter) return false;
    if (mutualOnly && myListing && !isMutualMatch(myListing, item)) return false;
    return true;
  });

  if (candidates.length === 0) {
    container.innerHTML = `<p class="empty-msg">No available swap passengers found for this train filter yet.</p>`;
    return;
  }

  container.innerHTML = "";
  candidates.forEach((person) => {
    const mutual = myListing ? isMutualMatch(myListing, person) : false;
    const sameCoach = myListing ? myListing.coach === person.coach : false;
    const alreadySent = state.requests.some(
      (r) =>
        r.status === "PENDING" &&
        r.requesterUserId === state.user.uid &&
        r.targetListingId === person.id
    );

    const card = document.createElement("div");
    card.className = "item-box";
    card.innerHTML = `
      <div>
        <strong>${escapeHtml(person.name)}</strong> — Train ${escapeHtml(person.trainNumber)} (${escapeHtml(person.journeyDate)})
        <span class="badges">
          <span class="badge badge-other-coach">${escapeHtml(maskPnr(person.pnr))}</span>
          ${mutual ? `<span class="badge badge-mutual">Mutual Match</span>` : ""}
          ${myListing ? `<span class="badge ${sameCoach ? "badge-coach" : "badge-other-coach"}">${sameCoach ? "Same Coach" : `Coach ${escapeHtml(person.coach)}`}</span>` : ""}
        </span>
        <div class="item-meta">
          Current Seat: <strong>${escapeHtml(person.coach)}-${person.berthNo} (${escapeHtml(person.currentBerthType)})</strong> |
          Wants: <strong>${escapeHtml(person.desiredBerthType)}</strong>
          ${person.note ? `<br />Note: <em>"${escapeHtml(person.note)}"</em>` : ""}
        </div>
      </div>
      <button class="btn btn-primary" type="button" ${alreadySent ? "disabled" : ""}>
        ${alreadySent ? "Swap Request Sent" : "Select & Request Swap"}
      </button>
    `;

    if (!alreadySent) {
      card.querySelector("button").addEventListener("click", () => sendSwapRequest(person));
    }
    container.appendChild(card);
  });
}

async function sendSwapRequest(targetListing) {
  const myListing = getMyOpenListing();
  if (!myListing) {
    alert("Publish your seat details in Step 3 first so the other passenger can see your berth.");
    return;
  }
  if (myListing.trainNumber !== targetListing.trainNumber || myListing.journeyDate !== targetListing.journeyDate) {
    alert("Select a passenger on the same train number and journey date.");
    return;
  }

  const duplicate = state.requests.some(
    (r) =>
      r.status === "PENDING" &&
      r.requesterUserId === state.user.uid &&
      r.targetListingId === targetListing.id
  );
  if (duplicate) {
    alert("You already sent a pending request to this passenger.");
    return;
  }

  try {
    await addDoc(requestsCol, {
      requesterUserId: state.user.uid,
      requesterName: myListing.name,
      requesterCoach: myListing.coach,
      requesterBerthNo: myListing.berthNo,
      requesterBerthType: myListing.currentBerthType,
      requesterDesiredBerth: myListing.desiredBerthType,
      requesterListingId: myListing.id,
      targetUserId: targetListing.ownerId,
      targetName: targetListing.name,
      targetCoach: targetListing.coach,
      targetBerthNo: targetListing.berthNo,
      targetBerthType: targetListing.currentBerthType,
      targetListingId: targetListing.id,
      trainNumber: targetListing.trainNumber,
      journeyDate: targetListing.journeyDate,
      status: "PENDING",
      createdAt: Date.now()
    });
  } catch (err) {
    console.error("Send swap request error:", err);
    alert("Unable to send swap request.");
  }
}

// --- STEPS 6, 7 & 8: ACCEPT / REJECT + GREEN / RED OUTCOME BANNERS ---
function renderRequests() {
  const container = document.getElementById("requestsList");
  if (!state.user || !container) return;

  const pending = state.requests.filter((r) => r.status === "PENDING");
  if (pending.length === 0) {
    container.innerHTML = `<p class="empty-msg">No pending swap requests right now.</p>`;
    return;
  }

  container.innerHTML = "";
  pending.forEach((req) => {
    const iAmTarget = req.targetUserId === state.user.uid;
    const row = document.createElement("div");
    row.className = "item-box";

    if (iAmTarget) {
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(req.requesterName)}</strong> wants to swap seats with you!
          <div class="item-meta">
            Offering: <strong>${escapeHtml(req.requesterCoach)}-${req.requesterBerthNo} (${escapeHtml(req.requesterBerthType)})</strong>
            for your <strong>${escapeHtml(req.targetCoach)}-${req.targetBerthNo} (${escapeHtml(req.targetBerthType)})</strong>
            • Train ${escapeHtml(req.trainNumber)} (${escapeHtml(req.journeyDate)})
          </div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn btn-accept" data-action="accept" type="button">Accept</button>
          <button class="btn btn-decline" data-action="reject" type="button">Reject</button>
        </div>
      `;
      row.querySelector('[data-action="accept"]').addEventListener("click", () => decideSwap(req, "ACCEPTED"));
      row.querySelector('[data-action="reject"]').addEventListener("click", () => decideSwap(req, "REJECTED"));
    } else {
      row.innerHTML = `
        <div>
          Swap request sent to <strong>${escapeHtml(req.targetName)}</strong> (${escapeHtml(req.targetCoach)}-${req.targetBerthNo})
          <div class="item-meta">Your seat: <strong>${escapeHtml(req.requesterCoach)}-${req.requesterBerthNo}</strong> • Train ${escapeHtml(req.trainNumber)} • Status: <strong>Pending</strong></div>
        </div>
      `;
    }

    container.appendChild(row);
  });
}

async function decideSwap(req, decision) {
  if (!state.user || req.targetUserId !== state.user.uid) return;

  try {
    await updateDoc(doc(db, "requests", req.id), {
      status: decision,
      resolvedAt: Date.now()
    });

    if (decision === "ACCEPTED") {
      await updateDoc(doc(db, "listings", req.requesterListingId), { status: "MATCHED" });
      await updateDoc(doc(db, "listings", req.targetListingId), { status: "MATCHED" });
    }
  } catch (err) {
    console.error("Decision error:", err);
    alert("Unable to record your decision.");
  }
}

function renderOutcomeBanners() {
  const container = document.getElementById("swapNotifications");
  if (!state.user || !container) return;

  const mySentOutcomes = state.requests.filter(
    (r) =>
      r.requesterUserId === state.user.uid &&
      (r.status === "ACCEPTED" || r.status === "REJECTED") &&
      !state.dismissedOutcomeIds.has(r.id)
  );

  container.innerHTML = "";
  mySentOutcomes.forEach((r) => {
    const banner = document.createElement("div");
    if (r.status === "ACCEPTED") {
      banner.className = "outcome-banner outcome-accepted";
      banner.innerHTML = `
        <div>
          Swap Confirmed! <strong>${escapeHtml(r.targetName)}</strong> accepted your swap on Train <strong>${escapeHtml(r.trainNumber)}</strong> (${escapeHtml(r.journeyDate)}).
          You move from <strong>${escapeHtml(r.requesterCoach)}-${r.requesterBerthNo}</strong> to <strong>${escapeHtml(r.targetCoach)}-${r.targetBerthNo}</strong>.
        </div>
        <button class="outcome-dismiss" type="button">Dismiss</button>
      `;
    } else {
      banner.className = "outcome-banner outcome-rejected";
      banner.innerHTML = `
        <div>
          The other person rejected your swap, please look for some other person.
        </div>
        <button class="outcome-dismiss" type="button">Dismiss</button>
      `;
    }

    banner.querySelector(".outcome-dismiss").addEventListener("click", () => {
      state.dismissedOutcomeIds.add(r.id);
      renderOutcomeBanners();
    });

    container.appendChild(banner);
  });
}

function maskPnr(pnr) {
  const s = String(pnr || "").trim();
  return s.length >= 4 ? `••••••${s.slice(-4)}` : "PNR";
}

function formatAuthError(code) {
  switch (code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists. Switch to Existing User (Log In).";
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Incorrect email or password.";
    default:
      return "Sign-in failed. Check your details and try again.";
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}