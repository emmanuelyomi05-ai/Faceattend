
const SUPABASE_URL = "https://adfjjwtshetncuopfdft.supabase.co";

const SUPABASE_KEY = "sb_publishable_ouXyghbDxC_TibTkzF_OnA_W9RLGzve";

const db = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

function showPage(page) {
  document.querySelectorAll("main section").forEach(section => {
    section.hidden = true;
  });

  document.getElementById(page).hidden = false;
  document.getElementById("message").textContent = "";
}

document.getElementById("registerForm").addEventListener("submit", async function(event) {
  event.preventDefault();

  const message = document.getElementById("message");

  const fullName = document.getElementById("fullname").value.trim();
  const matric = document.getElementById("matric").value.trim();
  const department = document.getElementById("department").value.trim();
  const level = document.getElementById("level").value;
  const email = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const consent = document.getElementById("consent").checked;

  if (!consent) {
    message.textContent = "Please provide consent.";
    return;
  }

  message.textContent = "Creating your account...";

  const { data, error } = await db.auth.signUp({
    email,
    password
  });

  if (error) {
    message.textContent = error.message;
    return;
  }

  if (!data.user) {
    message.textContent = "Account creation could not be confirmed.";
    return;
  }

  const { error: profileError } = await db
    .from("students")
    .insert({
      id: data.user.id,
      full_name: fullName,
      matric_number: matric,
      department,
      level
    });

  if (profileError) {
    message.textContent =
      "Account created, but profile setup needs attention: " +
      profileError.message;
    return;
  }

  message.textContent =
    "Registration submitted! Check your email if confirmation is required. Your account is awaiting admin approval.";
});
