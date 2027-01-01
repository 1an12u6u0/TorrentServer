import "./demo-backend.js";
const form=document.getElementById("login-form");
const error=document.getElementById("login-error");

const login_endpoint=`/auth/login`;

form.addEventListener("submit",async (event)=>{
    event.preventDefault();

    const password=document.getElementById("password").value;

    try{
        const res=await fetch(login_endpoint,{
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({password})
        });

        if(!res.ok){
            error.textContent="Login failed";
            return;
        }

        window.location.href="index.html";
    }
    catch{
        error.textContent="Could not connect to server";
    }
});