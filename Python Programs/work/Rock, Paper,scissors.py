import random

choices=("rock","paper","scissor")

print("Welcome to Rock,Paper,Scissors!")
user = input("Choose rock,paper,scissors:")

if user not in choices:
     print("Invalid choice!,Please choose rock,paper,or scissors.")
else:
     computer = random.choice(choices)
     print("Computer chose:",computer)
    
     if user == computer:
         print("It is a tie!")
     elif (
        (user == "rock" and computer == "scissors") or
         (user == "paper" and computer == "rock") or
         (user == "scissors" and computer == "paper")
       ):
             print("You win!")
     else:
           print("You lose!")

     
