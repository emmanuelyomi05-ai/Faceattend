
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

  const selected = document.getElementById(page);

  if (selected) {
    selected.hidden = false;
  }

  const message = document.getElementById("message");
  if (message) message.textContent = "";
}

document.getElementById("registerForm").addEventListener("submit", async function(event) {
  event.preventDefault();

  const message = document.getElementById("message");
  const button = this.querySelector('button[type="submit"]');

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

  if (!fullName || !matric || !department || !level || !email || !password) {
    message.textContent = "Please fill in all fields.";
    return;
  }

  button.disabled = true;
  message.textContent = "Creating your student account...";

  try {
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          matric_number: matric,
          department: department,
          level: level
        }
      }
    });

    if (error) throw error;

    if (!data.user) {
      throw new Error("Account creation could not be confirmed.");
    }

    message.textContent =
      "Registration submitted successfully! Check your email if confirmation is required. Your account is awaiting admin approval.";

    this.reset();

  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
