use blockchain::Fuji;
#[tokio::main]
async fn main() -> Result<(), &'static str> {
    let client = Fuji::new()?;
    println!("{}", serde_json::to_string(&client.quote().await?).unwrap());
    let hash = "0xa84385d13344d45ff6a11d2642fe93feb2fbddc58302c92b4ed42662b55a7a1d"
        .parse()
        .unwrap();
    let result = client.transaction(hash).await?;
    if result["tokenId"] != "1" {
        return Err("unexpected deployment mint");
    }
    println!("{result}");
    Ok(())
}
